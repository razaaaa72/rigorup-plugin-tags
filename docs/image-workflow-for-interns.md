# Realistic pictures: what happens and what you do

Checked by reading Antigravity 2.43.1 and its records on one Mac on 30 December 2026. 0.16.0 has not yet been run in it.

## Can Antigravity make them?

| Question | Answer |
| --- | --- |
| Does it have its own image generator? | Yes, a built-in `generate_image` tool |
| Does it accept a picture on the computer as a reference? | Yes, up to three local files |
| Can the selected Gemini model call it? | A Gemini model did, 34 times on 28 and 29 December, in 15 to 97 seconds. Not checked with every model in the menu |
| Can the result be imported directly? | Yes. It is saved on the computer and `import_prepared_picture` takes it |
| Does it need an API key or extra billing? | It asked for no key. It uses the Google account's own allowance; what that allowance is was not checked |
| Does the picture leave the computer? | **Yes.** The reference crop and the description go to Google through Antigravity |
| Can it run without a person? | Up to the approval. The plugin cannot call the generator: the model in the chat does |

## The steps

1. *Automatic.* The server finds the figure and records that it is a photograph. A drawing is refused from then on.
2. *Automatic.* The model prepares a request, calls Antigravity's generator and imports the file.
3. *Automatic.* The server checks size, that it is not flat artwork and that it is not a copy. The model compares it with the source.
4. **You.** One approval page opens for all waiting pictures. Compare, tick or refuse, sign with your RigorUp password. A micrograph or specimen needs someone who knows the subject.
5. *Automatic.* The signed picture is uploaded, saved with its question and compared once more.

You type nothing in chat for this. Words in chat approve nothing.

## Paid or not available

- **Optional and paid:** Google's API through `configure_image_generation` and `generate_prepared_google_picture`. Off by default. It runs only for a request a person signed as paid, and never as a fallback.
- **Not available:** the plugin calling Antigravity's generator itself; checking your remaining allowance; proving that a picture is scientifically right without a person.
- **When the generator is unavailable or the allowance is used up:** the picture stays open and the job is not complete. Continue the job later, or give a picture you may use with `import_picture_candidate`. It is approved in the same way.

## Before the first use

Someone must agree that crops of the source PDFs may be sent to Google through Antigravity. To send none, ask for pictures "from a description only": the request then holds text and no crop.
