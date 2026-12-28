# Editorial validation

Use [the drafts](drafts.md) as independent excerpts. Read each without this table first. The acceptance question is what a reader can explain or do after reading, not how many preferred expressions the draft contains.

| Excerpt            | First-pass issue                                                                           | Revision and second reading                                                                                                                                                              |
| ------------------ | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Introduction       | Three detached statements separated the runner from the language distinction.              | One sentence now connects the two choices. The Go example demonstrates what crosses the language boundary without listing supported languages.                                           |
| Getting started    | The server description repeated the same noun without explaining the test.                 | The command establishes the starting state. Changing only the expected greeting distinguishes a successful request from a passing assertion.                                             |
| Database isolation | Describing every copy as empty would hide seed data.                                       | The draft states that migrations define the initial contents, then makes the empty-table condition explicit. The primary key example explains both the scope and the limit of isolation. |
| HTTP retries       | A compressed jump from a lost reply to a successful retry hid who recognized the purchase. | Billing identifies the purchase. Checkout records the order. The query proves something the response cannot. The proxy belongs to this example.                                          |
| API reference      | A local variable named `inventory` looked like a registered binding.                       | The call now shows both `external` and `bind`. A reader can distinguish the output key from the binding name and see which lifecycle operations are absent.                              |
| Troubleshooting    | An unconditional rerun would assume the existing path was a trusted project.               | The remedy branches on what the reader finds. Neither path requires deleting files.                                                                                                      |

## Calibration decisions

The first review exposed three rules worth retaining: name the actor that changes state, test the boundary of the claim, and keep enough surrounding code to explain where a name comes from. The calibration set now distinguishes an immediate Redis read from expiration, and a connection string from a successful database query.

On the second reading, the introduction and concept give space to a technical distinction, the first-run section flows into an edit, and the reference moves directly to the call. The retry recipe needs more explanation than the reference because the caller and the database observe different outcomes. A shorter version would lose that distinction. This is how the Next.js, Vite and Bun influences should differ by page.

These are editorial judgments, not user research. Before promoting a draft, check it against the target release, run its linked setup and apply the [reader and publication checks](../references/review-checklist.md). A successful example does not validate unrelated failure modes or prove that a new reader understood the text.
