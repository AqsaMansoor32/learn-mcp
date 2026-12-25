# Bad vs. good tool design: `notes` vs. `get_note`

The deliberately bad example is in `src/bad-tool-example.ts`. It is for comparison only and is not imported or registered in `src/index.ts`.

| | Bad: `notes` | Good: `get_note` |
| --- | --- | --- |
| **Name** | A vague noun. It could mean list, read, create or manage notes. | Names both the action and the resource: get one note. Its words match how users ask ("read my note"). |
| **Description** | None. The model has to guess what it does and when to use it. | Says to read one note's full title and body by ID, and to call `list_notes` first when only the title is known. This separates it from `list_notes`, `create_note` and `delete_note`. |
| **Input schema** | `value: any` accepts any type, empty input or unknown fields, so mistakes fail only inside the handler. | `id` is a required, trimmed string of 1–64 characters, and the object is strict, so invalid input is rejected before the handler runs. |
| **Annotations** | None, so the host gets no hint that the tool only reads data. | `readOnlyHint: true` tells the host this is a safe read that does not change notes. |
| **Result and errors** | Returns raw KV text, or the plain text `Not found` as if it were a normal answer. | Returns structured content plus a short text summary. A missing note returns `isError: true` with a message telling the model to use `list_notes`. |

For a request like *"Read my note about Ali at Karachi Foods"*, the good tool is easier for the model to choose: its name, description and `id` field all say it reads one note. With `notes`, the model has to guess whether the tool lists, creates or reads notes, and which field holds the ID. The bad tool is never registered, so the live server exposes only the four well-designed notes tools.
