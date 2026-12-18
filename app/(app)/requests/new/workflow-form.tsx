"use client";

import type { GenerationBudget } from "@/lib/db/repositories/requestGeneration";
import { DETAIL_NAMES, DetailDialog } from "./detail-dialog";
import type { DetailKind } from "./actions";
import {
  useActionState,
  useOptimistic,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { IdentifierType, RequestType, RequestChannel } from "@prisma/client";
import { FieldError, FormFeedback } from "@/components/common/form-feedback";
import { RouteNegativeState } from "@/components/common/route-negative-state";
import { MaskedValue } from "@/components/common/masked-value";
import { revealIdentifierAction } from "../../vault/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  BROKER_CHOICE_LABELS,
  MORE_BROKER_CHOICES,
  NO_RECOMMENDED_BROKERS,
  REQUEST_TYPE_LABELS,
  REQUEST_CHANNEL_LABELS,
} from "@/lib/requests/labels";
import { readGoal, REQUEST_GOALS } from "@/lib/requests/goals";
import {
  normalizeTemplateLocale,
  SUPPORTED_TEMPLATE_LOCALES,
  TEMPLATE_LOCALE_META,
  type TemplateLocale,
} from "@/lib/templates/locales";
import { MAX_BROKERS_PER_WORKFLOW } from "@/lib/requests/fairUse";
import type { BrokerChoice, BrokerChoiceMode } from "@/lib/brokers/choices";
import { PRIVATE_POSTAL_REPLY } from "@/lib/requests/replyContactChoice";
import { initialActionState } from "@/lib/validation/actionResult";
import {
  createAccessWorkflow,
  createWorkflow,
  type WorkflowFields,
  type WorkflowState,
} from "./actions";
import { ListNavigation } from "@/components/common/list-navigation";

const subscribeHydration = () => () => {};

export function WorkflowForm({
  initial,
  budget,
  access,
  types,
  privateReceivingAvailable,
  identifiers,
  brokers,
  directory,
  mode,
}: {
  initial: WorkflowFields;
  budget: GenerationBudget;
  access?: {
    brokerId: string;
    route: string;
    channel: RequestChannel;
    destination: string;
  } | null;
  types: RequestType[];
  privateReceivingAvailable: boolean;
  identifiers: {
    id: string;
    type: IdentifierType;
    label: string;
    isEmployer: boolean;
    workspaceLabel: string | null;
    maskedPreview: string;
  }[];
  brokers: (BrokerChoice & { id: string; label: string; revision: string })[];
  mode: BrokerChoiceMode;
  directory: {
    nextCursor: string | null;
    cursor: string;
    search: string;
    selectionNotice: string | null;
    hasMatches: boolean;
    intent: string;
  };
}) {
  const router = useRouter();
  const [searching, startSearch] = useTransition();
  const [state, action, pending] = useActionState<WorkflowState, FormData>(
    access
      ? createAccessWorkflow.bind(null, {
          brokerId: access.brokerId,
          route: access.route,
        })
      : createWorkflow,
    initialActionState(initial)
  );
  const [requestType, setOptimisticType] = useOptimistic(initial.requestType);
  const [documentLocale, setDocumentLocale] = useState<TemplateLocale>(() =>
    normalizeTemplateLocale(initial.documentLocale)
  );
  const goal = readGoal(requestType);
  const [initialIdentifierIds] = useState(
    initial.identifierIds.split(",").filter(Boolean)
  );
  const [identifierChoices, setIdentifierChoices] = useState<Record<string, boolean>>({});
  const [postalSelection, setPostalSelection] = useState<{
    brokerId: string;
    matching: string;
    reply: string;
  }>();
  // A directory refresh is not a new deep link. Preserve even an explicit
  // empty selection, and remember the route each checkmark actually referred to.
  const snapshot = (ids: string[], notice: string | null = null) => ({
    intent: directory.intent,
    requestType: initial.requestType,
    notice,
    routes: new Map(
      brokers
        .filter((item) => ids.includes(item.id))
        .map((item) => [item.id, item.revision])
    ),
  });
  const [selection, setSelection] = useState(() =>
    snapshot(initial.brokerIds.split(",").filter(Boolean))
  );
  const [searchEdit, setSearchEdit] = useState<{ revision: string; value: string }>();
  const searchRevision = JSON.stringify([
    directory.intent,
    directory.search,
    directory.cursor,
  ]);
  const search =
    searchEdit?.revision === searchRevision ? searchEdit.value : directory.search;
  const newLink = selection.intent !== directory.intent;
  const newType = selection.requestType !== initial.requestType;
  const localIds = newLink
    ? initial.brokerIds.split(",").filter(Boolean)
    : [...selection.routes.keys()];
  const availableSelection = brokers.filter(
    (broker) =>
      localIds.includes(broker.id) &&
      // Paging/search can write the current selection into a new URL. An
      // already checked recipient must still pass its previous revision check.
      ((newLink && (newType || !selection.routes.has(broker.id))) ||
        (!newType && selection.routes.get(broker.id) === broker.revision))
  );
  const hasMixedPostalSelection =
    availableSelection.length > 1 &&
    availableSelection.some((broker) => broker.postalRightMatchingDetail);
  const selectedRoutes = hasMixedPostalSelection ? [] : availableSelection;
  const selectedBrokers = selectedRoutes.map(({ id }) => id);
  const dropped = localIds.length > selectedBrokers.length;
  if (newLink || newType || dropped) {
    // Forget dropped checks permanently, even if a route later reappears.
    setSelection(
      snapshot(
        selectedBrokers,
        hasMixedPostalSelection
          ? "Select this postal broker by itself."
          : dropped
            ? "A selected broker changed or is no longer available. Check the current route and choose again."
            : null
      )
    );
  }
  const scopedRoute = selectedRoutes[0]?.postalRightMatchingDetail;
  const scopedBrokerId = selectedBrokers[0] ?? "";
  const postalChoices =
    postalSelection?.brokerId === scopedBrokerId
      ? postalSelection
      : { brokerId: scopedBrokerId, matching: "", reply: "" };
  const postalAddressRequired = selectedRoutes.some(
    (broker) => broker.postalMatchingAddressRequired
  );
  const matchingOptions = identifiers.filter((identifier) =>
    scopedRoute === "companyName"
      ? identifier.isEmployer
      : identifier.type === "POSTAL_ADDRESS"
  );
  const replyOptions = identifiers.filter(
    ({ type }) =>
      type === "POSTAL_ADDRESS" || (scopedRoute === "companyName" && type === "EMAIL")
  );
  const chosenReply = replyOptions.find(({ id }) => id === postalChoices.reply);

  const [detail, setDetail] = useState<{ kind: DetailKind; returnTo: string } | null>(
    null
  );
  const allowPrivateReply = scopedRoute === "companyName" && privateReceivingAvailable;
  const hasReply = Boolean(
    chosenReply || (allowPrivateReply && postalChoices.reply === PRIVATE_POSTAL_REPLY)
  );
  const checkedIdentifier = (identifier: (typeof identifiers)[number]) =>
    identifierChoices[identifier.id] ??
    (initialIdentifierIds.includes(identifier.id) &&
      !(
        postalAddressRequired &&
        (identifier.type === "POSTAL_ADDRESS" || identifier.type === "PREVIOUS_ADDRESS")
      ));
  const hasPostal = identifiers.some(
    (item) => item.type === "POSTAL_ADDRESS" && checkedIdentifier(item)
  );
  const prerequisite = !selectedRoutes.length
    ? null
    : scopedRoute
      ? !matchingOptions.some(({ id }) => id === postalChoices.matching)
        ? scopedRoute === "companyName"
          ? "Choose an employer name for matching."
          : "Choose the current postal address for matching."
        : !hasReply
          ? "Choose where the broker can reply."
          : null
      : postalAddressRequired && !hasPostal
        ? "Select a current postal address."
        : !identifiers.some(checkedIdentifier)
          ? "Select a matching detail to include."
          : null;
  // Before hydration, both required selects are validated natively. Their
  // values cannot update React state with scripts off. Server checks still run.
  const hydrated = useSyncExternalStore(
    subscribeHydration,
    () => true,
    () => false
  );
  const nativePostalForm =
    !hydrated &&
    !!scopedRoute &&
    matchingOptions.length > 0 &&
    (replyOptions.length > 0 || allowPrivateReply);
  const tooMany = selectedRoutes.length > budget.maximum;
  const addDetail = (kind: DetailKind, returnTo: string) => (
    <Button
      type="button"
      className="whitespace-normal"
      variant="outline"
      disabled={pending || searching}
      onClick={() => setDetail({ kind, returnTo })}
    >
      Add {DETAIL_NAMES[kind]}
    </Button>
  );
  const optionLabel = (
    item: (typeof identifiers)[number],
    index: number,
    options: typeof identifiers
  ) => {
    const label = item.workspaceLabel
      ? `${item.workspaceLabel} · ${item.label}`
      : item.label;
    return options.some(
      (other) =>
        other.id !== item.id &&
        other.workspaceLabel === item.workspaceLabel &&
        other.label === item.label
    )
      ? `${label} (${index + 1})`
      : label;
  };
  const selectionNotice = selection.notice ?? directory.selectionNotice;
  const toggle = (values: string[], value: string) =>
    values.includes(value) ? values.filter((id) => id !== value) : [...values, value];
  const filters = {
    search: directory.search,
    type: initial.requestType,
    mode: mode === "practice" ? mode : undefined,
    brokers: selectedBrokers.join(","),
  };
  const move = (next: Record<string, string | undefined>, type?: string) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(next)) if (value) query.set(key, value);
    startSearch(() => {
      if (type) setOptimisticType(type);
      router.push(`/requests/new?${query}`, { scroll: false });
    });
  };
  const searchDirectory = () => move({ ...filters, search: search.trim() });
  const otherMode = new URLSearchParams();
  if (initial.requestType) otherMode.set("type", initial.requestType);
  if (mode !== "practice") otherMode.set("mode", "practice");
  // React also resets a form when the action returns validation feedback.
  // Preserve native checks alongside the controlled selection; successful
  // generation redirects and unmounts the composer.
  const composer = (
    <form
      action={action}
      onReset={(event) => event.preventDefault()}
      className="flex flex-col gap-8"
      aria-busy={pending}
    >
      <input type="hidden" name="profileId" value={initial.profileId} />
      {!access && (
        <>
          <input type="hidden" name="mode" value={mode} />
          {selectedRoutes.map((broker) => (
            <input
              key={broker.id}
              type="hidden"
              name="routeRevision"
              value={broker.revision}
            />
          ))}
        </>
      )}
      <FormFeedback state={state} />
      {state.existingRequestIds?.length ? (
        <div className="space-y-2">
          <p className="text-sm">
            A request like this already exists. Continue with the existing one instead of
            creating a duplicate:
          </p>
          <ul className="list-inside list-disc text-sm">
            {state.existingRequestIds.map((id, index) => (
              <li key={id}>
                <Link className="underline" href={`/requests/${encodeURIComponent(id)}`}>
                  Open request {index + 1}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="grid min-w-0 items-start gap-6 @4xl:grid-cols-[minmax(0,1.65fr)_minmax(19rem,1fr)] @5xl:gap-9">
        <div className="min-w-0 space-y-6">
          {access ? (
            <section aria-labelledby="access-recipient" className="space-y-4">
              <input type="hidden" name="brokerId" value={access.brokerId} />
              <input type="hidden" name="requestType" value="ACCESS" />
              <div className="space-y-1">
                <p className="text-xs font-medium text-muted-foreground">
                  Access request · One recipient
                </p>
                <h2
                  className="text-lg font-semibold tracking-tight [overflow-wrap:anywhere]"
                  id="access-recipient"
                >
                  {availableSelection[0]?.label}
                </h2>
                <p className="text-sm">Possible, not confirmed</p>
              </div>
              <div className="space-y-1.5 border-y py-4 text-sm">
                <p className="font-medium">{REQUEST_CHANNEL_LABELS[access.channel]}</p>
                <p className="[overflow-wrap:anywhere] whitespace-pre-line">
                  {access.destination}
                </p>
              </div>
              <p className="max-w-prose text-sm leading-6 text-muted-foreground">
                {access.channel === "EMAIL"
                  ? "Email requires your separate approval of this exact message before it can enter the sending queue."
                  : "After approval you submit the letter yourself and record the date here. Brokermogger will not contact this broker for you."}
              </p>
              <Link
                className="inline-block text-sm underline underline-offset-4"
                href="/brokers/access"
                prefetch={false}
              >
                Choose another broker
              </Link>
              <FieldError id="brokerIds-error" message={state.fieldErrors.brokerIds} />
              <FieldError
                id="requestType-error"
                message={state.fieldErrors.requestType}
              />
            </section>
          ) : (
            <>
              <fieldset
                className="space-y-2"
                aria-describedby="requestType-hint requestType-error"
                aria-invalid={Boolean(state.fieldErrors.requestType)}
              >
                <legend className="mb-1 text-base font-semibold tracking-tight">
                  Request type
                </legend>
                <p id="requestType-hint" className="text-sm text-muted-foreground">
                  {goal && (
                    <strong className="font-medium text-foreground">
                      {REQUEST_GOALS[goal]}.{" "}
                    </strong>
                  )}
                  These options have rules and letters for this location. Choose one to
                  see matching brokers. For a follow-up, open the original request.
                </p>
                {types.length ? (
                  <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-1.5 pt-1.5">
                    {types.map((type) => (
                      <label
                        key={type}
                        className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md border bg-card px-3 py-1 text-[13px] transition-colors hover:bg-muted has-checked:border-foreground has-checked:font-medium pointer-fine:md:min-h-9"
                      >
                        <input
                          type="radio"
                          name="requestType"
                          value={type}
                          checked={requestType === type}
                          onChange={() => {
                            setPostalSelection(undefined);
                            move({ ...filters, brokers: undefined, type }, type);
                          }}
                          disabled={pending}
                          className="size-4"
                        />
                        <span className="capitalize">
                          {type === "DELETION"
                            ? "Deletion / erasure"
                            : REQUEST_TYPE_LABELS[type]}
                        </span>
                      </label>
                    ))}
                  </div>
                ) : (
                  <RouteNegativeState
                    kind="no-approved-route"
                    headingLevel={3}
                    detail="The instance maintainer needs to add a rule and letter before you can start a request here."
                  />
                )}
                <FieldError
                  id="requestType-error"
                  message={state.fieldErrors.requestType}
                />
              </fieldset>
              <fieldset
                className="space-y-3 border-t pt-3"
                aria-describedby="brokerIds-hint brokerIds-error"
                aria-invalid={Boolean(state.fieldErrors.brokerIds)}
              >
                <legend className="bg-background pr-3 text-base font-semibold tracking-tight">
                  Brokers
                </legend>
                <p id="brokerIds-hint" className="text-sm text-muted-foreground">
                  {mode === "practice"
                    ? "Practice mode: fictional brokers only, with simulated delivery. Nothing you do here contacts a real broker."
                    : "These methods match your location and request type. You approve each message separately. You submit manual requests yourself."}{" "}
                  {scopedRoute ? (
                    "Prepare this postal request separately."
                  ) : (
                    <>Current batch limit: {budget.maximum}.</>
                  )}
                </p>
                <Link
                  className="block w-fit text-sm underline"
                  href={`/requests/new?${otherMode}`}
                >
                  {mode === "practice"
                    ? "Back to recommended brokers"
                    : "Practise with fictional brokers"}
                </Link>
                <div className="flex flex-wrap items-end gap-3">
                  <div className="min-w-0 flex-[1_1_11rem] space-y-2">
                    <Label htmlFor="broker-search">Find a broker</Label>
                    <Input
                      id="broker-search"
                      type="search"
                      value={search}
                      onChange={(event) =>
                        setSearchEdit({
                          revision: searchRevision,
                          value: event.target.value,
                        })
                      }
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          searchDirectory();
                        }
                      }}
                      maxLength={100}
                      disabled={pending || searching}
                      placeholder="Broker name"
                    />
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={searchDirectory}
                    disabled={pending || searching}
                  >
                    {searching ? "Searching…" : "Search brokers"}
                  </Button>
                </div>
                <p className="text-sm" role="status">
                  {searching
                    ? "Updating the broker list…"
                    : `${selectedBrokers.length} broker${selectedBrokers.length === 1 ? "" : "s"} selected.`}
                  {!searching && selectionNotice ? (
                    <span className="block">{selectionNotice}</span>
                  ) : null}
                </p>
                <div
                  className="max-h-80 divide-y overflow-y-auto overscroll-contain rounded-md border bg-card"
                  role="region"
                  aria-label="Available brokers"
                  tabIndex={0}
                >
                  {!searching &&
                    brokers.map((broker) => {
                      const checked = selectedBrokers.includes(broker.id);
                      return (
                        <label
                          key={broker.id}
                          className="flex min-h-11 cursor-pointer items-start gap-3 px-3.5 py-3 text-sm hover:bg-muted has-checked:bg-muted/70 has-disabled:cursor-default"
                        >
                          <input
                            type="checkbox"
                            name="brokerId"
                            value={broker.id}
                            checked={checked}
                            onChange={() => {
                              setPostalSelection(undefined);
                              setSelection(snapshot(toggle(selectedBrokers, broker.id)));
                            }}
                            disabled={
                              pending ||
                              (!checked &&
                                (selectedBrokers.length >= MAX_BROKERS_PER_WORKFLOW ||
                                  Boolean(scopedRoute) ||
                                  (Boolean(broker.postalRightMatchingDetail) &&
                                    selectedBrokers.length > 0)))
                            }
                            aria-labelledby={`broker-${broker.id}-name`}
                            aria-describedby={`broker-${broker.id}-route`}
                            className="mt-0.5 size-4 shrink-0"
                          />
                          <span className="min-w-0 break-words [&>span:first-child]:font-medium">
                            <span id={`broker-${broker.id}-name`}>{broker.label}</span>
                            <span
                              id={`broker-${broker.id}-route`}
                              className="mt-0.5 block text-[13px] text-muted-foreground"
                            >
                              {BROKER_CHOICE_LABELS[broker.route]}
                              {broker.postalRightMatchingDetail
                                ? " · Prepare separately"
                                : ""}
                              {broker.sourceReviewDue
                                ? " · Source needs a fresh check"
                                : ""}
                            </span>
                          </span>
                        </label>
                      );
                    })}
                  {!searching && !directory.hasMatches ? (
                    <p className="p-3 text-sm text-muted-foreground">
                      {directory.nextCursor
                        ? MORE_BROKER_CHOICES
                        : mode === "practice"
                          ? "No fictional practice broker matches this search and request type."
                          : NO_RECOMMENDED_BROKERS}
                    </p>
                  ) : null}
                </div>
                {searching ? null : (
                  <ListNavigation
                    path="/requests/new"
                    filters={filters}
                    cursor={directory.cursor}
                    nextCursor={directory.nextCursor}
                    label="Broker choices"
                  />
                )}
                <FieldError id="brokerIds-error" message={state.fieldErrors.brokerIds} />
              </fieldset>
            </>
          )}
        </div>
        <div className="min-w-0 space-y-4 rounded-lg border bg-card p-4 sm:p-5">
          {scopedRoute ? (
            <fieldset key={selectedBrokers[0]} className="space-y-4">
              <legend className="mb-1 text-base font-semibold tracking-tight">
                Identifiers to include
              </legend>
              <div className="space-y-2">
                {matchingOptions.length > 0 ? (
                  <>
                    <Label htmlFor="postal-matching">
                      {scopedRoute === "companyName"
                        ? "Employer for matching"
                        : "Postal address for matching"}
                    </Label>
                    <select
                      id="postal-matching"
                      name="identifierId"
                      required
                      value={postalChoices.matching}
                      onChange={(event) =>
                        setPostalSelection({
                          ...postalChoices,
                          matching: event.target.value,
                        })
                      }
                      aria-invalid={Boolean(state.fieldErrors.identifierIds)}
                      aria-describedby="postal-matching-hint identifierIds-error"
                      className="min-h-11 w-full min-w-0 rounded-md border border-input bg-card px-2.5 text-sm pointer-fine:md:min-h-9"
                    >
                      <option value="">Choose one</option>
                      {matchingOptions.map((item, index) => (
                        <option key={item.id} value={item.id}>
                          {optionLabel(item, index, matchingOptions)}
                        </option>
                      ))}
                    </select>
                  </>
                ) : (
                  <div className="space-y-2">
                    <p className="text-sm font-medium">
                      {scopedRoute === "companyName"
                        ? "A matching employer name is missing."
                        : "A current postal address is missing."}
                    </p>
                    {addDetail(
                      scopedRoute === "companyName" ? "EMPLOYER" : "POSTAL_ADDRESS",
                      "postal-matching"
                    )}
                  </div>
                )}
                <p
                  id="postal-matching-hint"
                  className="text-[13px] leading-5 text-muted-foreground"
                >
                  {scopedRoute === "companyName"
                    ? "The broker uses the employer of the person named in this request to find their record. Save it as an Employer name in the "
                    : "The broker uses the address to locate the record. Save a current postal address under Addresses in the "}
                  <Link className="underline" href="/vault">
                    Vault
                  </Link>
                  .
                </p>
                <FieldError
                  id="identifierIds-error"
                  message={state.fieldErrors.identifierIds}
                />
              </div>
              <div className="space-y-2">
                {replyOptions.length > 0 || allowPrivateReply ? (
                  <>
                    <Label htmlFor="postal-reply">Letter reply contact</Label>
                    <select
                      id="postal-reply"
                      name="replyContactId"
                      required
                      value={postalChoices.reply}
                      onChange={(event) =>
                        setPostalSelection({
                          ...postalChoices,
                          reply: event.target.value,
                        })
                      }
                      aria-invalid={Boolean(state.fieldErrors.replyContactId)}
                      aria-describedby="postal-reply-hint replyContactId-error"
                      className="min-h-11 w-full min-w-0 rounded-md border border-input bg-card px-2.5 text-sm pointer-fine:md:min-h-9"
                    >
                      <option value="">Choose one</option>
                      {scopedRoute === "companyName" && privateReceivingAvailable && (
                        <option value={PRIVATE_POSTAL_REPLY}>
                          Private receiving address
                        </option>
                      )}
                      {replyOptions.map((item, index) => (
                        <option key={item.id} value={item.id}>
                          {optionLabel(item, index, replyOptions)}
                        </option>
                      ))}
                    </select>
                  </>
                ) : (
                  <div className="space-y-2">
                    <p className="text-sm font-medium">A reply contact is missing.</p>
                    {scopedRoute === "companyName" ? (
                      <div className="flex flex-wrap gap-2">
                        {addDetail("EMAIL", "postal-reply")}
                        {addDetail("POSTAL_ADDRESS", "postal-reply")}
                      </div>
                    ) : (
                      <p className="text-sm">
                        Add a current postal address above, then choose a reply address
                        separately.
                      </p>
                    )}
                  </div>
                )}
                {chosenReply && (
                  <MaskedValue
                    key={chosenReply.id}
                    label="selected reply contact"
                    maskedValue={chosenReply.maskedPreview}
                    loadValue={() => revealIdentifierAction(chosenReply.id)}
                  />
                )}
                <p
                  id="postal-reply-hint"
                  className="text-[13px] leading-5 text-muted-foreground"
                >
                  The letter shares this contact with the broker so it can reply. Choose a
                  safe address from the{" "}
                  <Link className="underline" href="/vault">
                    Vault
                  </Link>
                  {scopedRoute === "companyName" && privateReceivingAvailable
                    ? " or use the private receiving address for this account"
                    : ""}
                  .
                </p>
                <FieldError
                  id="replyContactId-error"
                  message={state.fieldErrors.replyContactId}
                />
              </div>
            </fieldset>
          ) : (
            <fieldset
              id="matching-identifiers"
              tabIndex={-1}
              className="space-y-2"
              aria-describedby="identifierIds-hint identifierIds-error"
              aria-invalid={Boolean(state.fieldErrors.identifierIds)}
            >
              <legend className="mb-1 text-base font-semibold tracking-tight">
                Identifiers to include
              </legend>
              <p
                id="identifierIds-hint"
                className="text-[13px] leading-5 text-muted-foreground"
              >
                Select only what the broker needs to find the record. The letter also uses
                profile details such as the person’s name. Review the exact fields before
                approval.
                {postalAddressRequired && (
                  <>
                    {" "}
                    Select a current postal address for this route. You can add one under
                    Addresses in the{" "}
                    <Link className="underline" href="/vault">
                      Vault
                    </Link>
                    .
                  </>
                )}
              </p>
              {postalAddressRequired &&
              !identifiers.some(({ type }) => type === "POSTAL_ADDRESS")
                ? addDetail("POSTAL_ADDRESS", "matching-identifiers")
                : null}
              {identifiers.map((identifier) => (
                <label
                  key={identifier.id}
                  className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-md border px-3 py-2 text-sm hover:bg-muted has-checked:border-foreground pointer-fine:md:min-h-9"
                >
                  <input
                    type="checkbox"
                    name="identifierId"
                    value={identifier.id}
                    checked={checkedIdentifier(identifier)}
                    onChange={(event) => {
                      const checked = event.target.checked;
                      setIdentifierChoices((choices) => ({
                        ...choices,
                        [identifier.id]: checked,
                      }));
                    }}
                    disabled={pending}
                    className="size-4 shrink-0"
                  />
                  <span className="min-w-0 break-words">{identifier.label}</span>
                </label>
              ))}
              {!identifiers.length && !postalAddressRequired
                ? addDetail("EMAIL", "matching-identifiers")
                : null}
              <FieldError
                id="identifierIds-error"
                message={state.fieldErrors.identifierIds}
              />
            </fieldset>
          )}

          <div className="space-y-2">
            <Label htmlFor="document-locale">Request letter language</Label>
            <select
              id="document-locale"
              name="documentLocale"
              value={documentLocale}
              onChange={(event) =>
                setDocumentLocale(normalizeTemplateLocale(event.target.value))
              }
              disabled={pending}
              aria-describedby="document-locale-hint"
              className="min-h-11 w-full min-w-0 rounded-md border border-input bg-card px-2.5 text-sm pointer-fine:md:min-h-9"
            >
              {SUPPORTED_TEMPLATE_LOCALES.map((code) => (
                <option key={code} value={code}>
                  {TEMPLATE_LOCALE_META[code].label}
                </option>
              ))}
            </select>
            <p
              id="document-locale-hint"
              className="text-[13px] leading-5 text-muted-foreground"
            >
              Choose the language for the drafted request independently of the app
              interface language. {TEMPLATE_LOCALE_META[documentLocale].reviewNote}
            </p>
          </div>

          <div className="space-y-3 border-t pt-4">
            <div id="workflow-summary" className="space-y-1 text-[13px] leading-5">
              <p className="font-medium">
                {!selectedRoutes.length
                  ? "Select a broker to continue"
                  : selectedRoutes.length === 1
                    ? selectedRoutes[0]!.label
                    : `${selectedRoutes.length} separate drafts`}
              </p>
              <p aria-live="polite" className="text-sm font-medium">
                {budget.maximum === 0
                  ? "No drafts left right now."
                  : tooMany
                    ? `Select at most ${budget.maximum}. Your selections are still here.`
                    : nativePostalForm
                      ? "Choose both matching and reply details above."
                      : prerequisite}
              </p>
              <p className="text-muted-foreground">
                Preparing a draft shares nothing with a broker. Check the recipient,
                fields and full text before you approve.
              </p>
            </div>
            <div className="text-[13px] leading-5 text-muted-foreground">
              <p>
                Current batch limit: {budget.maximum}.{" "}
                {budget.daily !== null
                  ? `${budget.daily} daily and ${budget.monthly} monthly slots left. `
                  : ""}
                {budget.newAccount && "A smaller batch limit applies to new accounts. "}
                Limits are checked again when you prepare drafts.
              </p>
              <button
                type="button"
                className="min-h-11 text-foreground underline underline-offset-4 pointer-fine:md:min-h-9"
                disabled={pending || searching}
                onClick={() => startSearch(() => router.refresh())}
              >
                Refresh limits and routes
              </button>
            </div>
            <Button
              type="submit"
              disabled={
                pending ||
                searching ||
                !requestType ||
                (Boolean(prerequisite) && !nativePostalForm) ||
                tooMany ||
                !types.length ||
                !identifiers.length ||
                !selectedBrokers.length
              }
              className="w-full"
              aria-describedby="workflow-summary"
            >
              {access
                ? pending
                  ? "Preparing access draft…"
                  : "Prepare access draft"
                : pending
                  ? "Preparing drafts…"
                  : "Generate drafts"}
            </Button>
          </div>
        </div>
      </div>
    </form>
  );
  return (
    <>
      <DetailDialog
        profileId={initial.profileId}
        detail={detail}
        onClose={() => setDetail(null)}
      />
      {composer}
    </>
  );
}
