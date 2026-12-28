# Check evaluation

`npm run eval` runs the checks on 30 invented ads in [ads.ts](ads.ts), 7 of them with no problems, and compares the result with labels written from the rule list before the first run.

## Result, December 28, 2026

| Checks | Rules counted | Caught | Missed | False alarms |
| --- | --- | --- | --- | --- |
| Fixed rules alone | Fixed rules | 23 of 25 | 2 | 0 |
| Fixed rules alone | All rules | 23 of 31 | 8 | 0 |
| Fixed rules with AI | All rules | Not run: no API key yet | | |

The two missed by fixed rules are unusual wordings: "federal homeowner relief program" and "We never say no. Your loan is already waiting for you." The rules were not changed afterwards to catch them. The other six need the AI check.

## Limits

- The set is small, and the same author wrote the rules and the ads, so expect real ads to do worse.
- An ad counts as caught when the right rule is found. The wording of the finding is not scored.
- With an API key, the script uses the app's daily AI limit and cache. It leaves out ads whose AI check failed and lists them.
