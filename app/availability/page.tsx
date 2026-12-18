import { PublicHeader } from "@/components/layout/public-header";
import { InstancePublicFooter } from "@/components/layout/instance-public-footer";
import { AvailabilityForm } from "./availability-form";

export const metadata = {
  title: "Check request options",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

export default function AvailabilityPage() {
  return (
    <>
      <PublicHeader authMode="single" />
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-3xl flex-1 px-4 py-10 sm:px-6 sm:py-16"
      >
        <h1 className="font-heading text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
          What can I do here?
        </h1>
        <p className="mt-3 max-w-prose leading-6 text-pretty text-muted-foreground">
          Check this instance’s catalogue before you sign in. Start with where you live,
          then choose what you want to do in everyday words — you will see which reviewed
          ways this instance offers, including what each channel expects from you. No name
          or email is needed. This does not search broker records or contact anyone.
        </p>
        <AvailabilityForm />
      </main>
      <InstancePublicFooter />
    </>
  );
}
