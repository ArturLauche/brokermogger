import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function ListFilters({
  path,
  prefix,
  searchLabel,
  values,
  selects = [],
  hidden = {},
  resetHref = path,
}: {
  path: string;
  prefix: string;
  searchLabel?: string;
  values: Record<string, string | undefined>;
  selects?: {
    name: string;
    label: string;
    options: { value: string; label: string }[];
  }[];
  hidden?: Record<string, string | undefined>;
  resetHref?: string;
}) {
  return (
    <form
      key={JSON.stringify({ values, hidden })}
      method="get"
      action={path}
      className="@container flex min-w-0 flex-wrap items-end gap-x-3 gap-y-2 border-y py-3"
    >
      {Object.entries(hidden).map(([name, value]) =>
        value ? <input key={name} type="hidden" name={name} value={value} /> : null
      )}
      {searchLabel ? (
        <div className="min-w-0 flex-[1_1_16rem] space-y-1.5">
          <Label htmlFor={`${prefix}-search`} className="text-xs text-muted-foreground">
            {searchLabel}
          </Label>
          <Input
            id={`${prefix}-search`}
            name="search"
            type="search"
            defaultValue={values.search ?? ""}
            maxLength={100}
          />
        </div>
      ) : null}
      {selects.map((select) => (
        <div
          key={select.name}
          className="min-w-0 flex-[1_1_9.5rem] space-y-1.5 @3xl:max-w-60"
        >
          <Label
            htmlFor={`${prefix}-${select.name}`}
            className="text-xs text-muted-foreground"
          >
            {select.label}
          </Label>
          <select
            id={`${prefix}-${select.name}`}
            name={select.name}
            defaultValue={values[select.name] ?? "all"}
            className="h-11 w-full min-w-0 rounded-md border border-input bg-card px-3 text-sm transition-[border-color,box-shadow] duration-150 outline-none hover:border-foreground/45 focus-visible:border-ring focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid pointer-fine:md:h-9"
          >
            {select.options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
      ))}
      <div className="flex items-center gap-2">
        <Button type="submit" variant="secondary">
          Apply filters
        </Button>
        <Button asChild variant="ghost" size="sm">
          <Link href={resetHref}>Reset</Link>
        </Button>
      </div>
    </form>
  );
}
