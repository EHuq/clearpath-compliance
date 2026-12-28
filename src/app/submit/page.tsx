import type { Metadata } from "next";
import { switchRole } from "@/app/actions";
import { Empty, Notice, PageHead } from "@/components/ui";
import { SubmitButton } from "@/components/ui/submit-button";
import { can, currentStaff, STAFF } from "@/lib/core/actors";
import { SubmitForm } from "./form";

export const metadata: Metadata = { title: "Submit an ad" };

export default async function SubmitPage() {
  const me = await currentStaff();
  if (!can(me, "asset.submit")) {
    const marketer = STAFF.find(({ role }) => role === "marketer")!;
    return (
      <>
        <PageHead title="Submit an ad" />
        <Empty title="Marketers submit ads">
          <form action={switchRole} className="stack">
            <p>You are viewing as {me.name}, a {me.role}. Reviewers can&apos;t submit, so they never approve their own ad. Marketers and leads can.</p>
            <input type="hidden" name="staff" value={marketer.id} />
            <div><SubmitButton busy="Switching…">Continue as {marketer.name}</SubmitButton></div>
          </form>
        </Empty>
      </>
    );
  }
  return (
    <>
      <PageHead title="Submit an ad">Check your draft, fix what you agree with, then send it to compliance.</PageHead>
      <Notice tone="warn"><strong>Demo: use invented ads only.</strong> The text and image go to a free AI service that may keep them. Don&apos;t enter real or personal information.</Notice>
      <SubmitForm />
    </>
  );
}
