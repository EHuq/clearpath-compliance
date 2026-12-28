# Workflows

## Status of an ad

```mermaid
stateDiagram-v2
  [*] --> in_review: submit
  in_review --> changes_requested: request changes
  in_review --> approved: approve
  changes_requested --> in_review: new version
  approved --> needs_rereview: a quoted rate changes
  needs_rereview --> approved: approve
  needs_rereview --> changes_requested: request changes
  needs_rereview --> in_review: new version
  in_review --> withdrawn
  changes_requested --> withdrawn
  approved --> withdrawn
  needs_rereview --> withdrawn
```

Any other move is refused with `wrong_status`.

## Who may do what

| Action | Marketer | Reviewer | Lead | Partner |
| --- | --- | --- | --- | --- |
| Submit, revise, withdraw | Internal ads | | Any ad | Own ads only |
| Edit an ad that is in review | | Yes | Yes | |
| Decide findings, approve, request changes | | Yes | Yes | |
| Assign, retry the AI check | | Yes | Yes | |
| Change rates, manage partners | | | Yes | |
| See and export the audit trail | Yes | Yes | Yes | |

A marketer can revise any internal ad, because this is a small demo team. A reviewer can't submit ads. They can edit one during review and approve the result, so a small fix doesn't need a round trip. The approval then says it includes their own edits.

A lead can do everything, including sending or withdrawing an affiliate's ad. The screens are not designed around a lead doing a marketer's job, but nothing blocks it. If a lead approves an ad they sent a version of, the approval says so on the ad, in the audit trail and in the export.

## Submit

1. The submitter fills in the form and chooses **Check draft**. Nothing is saved. Rules and AI findings appear with fixes.
2. They edit and check again, or choose **Submit for review**. Open findings do not block submitting: a person may disagree with the check.
3. The ad, version 1, rule findings, linked rates and the event are saved together.
4. The AI check finishes in the background, from the cache if the draft was checked. The review page shows "AI check running" and refreshes itself.

## Review

1. The reviewer opens the top of the queue. The ad is on one side with the flagged words highlighted, and findings are on the other.
2. For each finding they **accept** it (it must be fixed) or **dismiss** it with a reason. If it was dismissed on an earlier version, the old reason is shown and can be reused.
3. They **approve**, or **request changes**. Accepted findings go to the submitter with their fixes.
4. The next ad opens.

**A reviewer can also fix the ad themselves.** They press **Edit this ad**, and the fixed rules run as they type. Saving adds a version, runs both checks and shows what changed from the submitter's version. The ad keeps its status and place in the queue until someone approves it. The submitter's version stays on record, and they see the approved wording.

Approval is blocked while the check is running, while a high or medium finding is open, or while any finding is accepted. If the AI did not run, the reviewer must tick "I reviewed this without the AI check", and that is recorded.

## Revise

1. The submitter sees the reviewer's note and accepted findings, edits the copy and says what changed.
2. The new version is checked like the first.
3. The reviewer sees changed words, plus findings that are fixed, remaining and new.

## A rate changes

1. The lead edits a rate and sees which live ads and partners quote it before confirming.
2. Those live ads move to **Re-review needed** with the new rate as the suggested fix. Ads in review get the finding too. Ads waiting on changes are checked when the next version arrives.
3. The live ads go to the top of the queue.

The product does not take ads offline or email partners. The lead sees who to contact.

## When things go wrong

| Situation | What happens |
| --- | --- |
| AI is slow, down or over its limit | Try the fallback model, then finish as rules only with a note and a retry button |
| AI job dies without finishing | After 2 minutes it counts as rules only |
| AI returns something malformed | Treated as a failure, never as "no problems found" |
| Two reviewers act at once | The row is locked; the second person sees "This ad was already approved" |
| A new version arrives during a review | The action is refused with a link to the latest version |
| Double click on submit | The button is disabled while sending. A repeated revision is refused as unchanged |
| Database error | Nothing is half saved. The form keeps its text and shows a retry message |
| Unknown or replaced partner link | One "This link is not valid" page, with no detail |
