# Content provenance

Content provenance lets people check whether something was made by your AI apps. With `provenance:` in an app's ai-app.yaml, the server marks what the app sends:

- **Every answer** carries a signed record over its exact bytes, in the `X-AIApp-Provenance` header. The server also keeps the record under the content's hash.
- **Pictures, audio and video** also carry a [C2PA](https://c2pa.org) manifest (Content Credentials) inside the file. It says the content was made by AI (`trainedAlgorithmicMedia`) and which app made it. It is signed with the same certificate.

Anyone with the content can then ask the server whether it was made here, or check the C2PA manifest with any C2PA tool.

## Turn it on

```yaml
provenance: {}            # mark what this app sends
```

```yaml
provenance:
  c2pa: true              # embed C2PA manifests in pictures, audio, video and documents (default true)
  required: false         # true: refuse to send content that couldn't be marked (502)
  watermark: false        # true: also hide a watermark in JPEG, PNG and WebP pictures (below)
```

That is all an app needs. Marking happens on the way out: handlers don't change.

| Content | What it gets |
|---|---|
| JPEG, PNG, WebP, GIF, TIFF and SVG pictures; MP3, WAV and M4A audio; MP4 and MOV video; PDF, Word (.docx), Excel (.xlsx) and PowerPoint (.pptx) documents | A C2PA manifest inside the file, and the signed record |
| Text, JSON, HTML and anything else | The signed record |
| [Generated pages](../build/pages.md) | The signed record, over the page after the server has cleaned it |
| Streamed answers (server-sent events) | A signed record over the answer's text, in the `end` event (below) |

### Streamed answers { #streams }

A streamed answer can't carry a header that depends on all of its text, because the header goes first. So once the answer has gone, the server signs a record over its text and puts it in the `end` event's metadata as `provenance`:

```text
event: end
data: {"provenance": "eyJ2Ijox...", ...}
```

The text is the answer as a client puts it together: the `data` of each message event, one after another, or the text of a `replace` event when an output guardrail changed it. The record is kept under that text's hash, so the text alone checks at `/provenance/verify` as `text/plain; charset=utf-8`. The browser client gives the metadata with the `end` event. A stream can't be held back once it has started, so when no record can be signed, the `end` event says `provenance_error` instead, even with `required: true`.

A C2PA manifest needs `c2pa-python` in the server's Python. The server's container image has it. Elsewhere, run `pip install c2pa-python`. If embedding fails, the content still goes out with its signed record, plus `X-AIApp-Provenance-C2PA: failed`, unless `required: true`. Marked responses are at most 36 MB.

!!! note "Plain text can't carry a mark that survives"
    A record or a watermark hidden in text is lost as soon as someone copies the text, retypes it or changes a word. So text is checked another way: the server keeps a signed record under the text's hash, and anyone holding the exact text can ask. Changed text no longer matches. It may be a human's edit of an AI answer, and the server can't tell.

### Watermarks in pictures { #watermarks }

A C2PA manifest is metadata: re-saving a picture, resizing it or posting it on most sites removes it, and the record kept by hash only matches the exact bytes. With `watermark: true`, the server also hides a watermark in the picture's pixels before it signs it. The watermark survives those changes and says only one thing: this server's AI made the picture.

```yaml
provenance:
  watermark: true
```

- The pattern comes from a key only this server holds, the same on every server of a cluster. Another server's watermark doesn't count.
- It is weighted by how busy each part of the picture is, so smooth areas get almost none of it and the change sits where it is hardest to see. It is hard to see, though not impossible: on the photos measured, PSNR was 41 dB on average and 35 dB at worst, on a photo with much fine detail.
- **Checking.** When a picture has no record and no intact manifest, `/provenance/verify` looks for the watermark. Its `watermark` answer has a `score`, which is about 0 for pictures without it. Above 5 the watermark counts as found, and `made_here` is true: made here by AI, and changed since. The score doesn't say which answer the picture came from; the record and manifest do, while the bytes are unchanged.
- **What it survives**, measured on photos (ADR 0138): saving as JPEG at quality 85, 75 and 50; halving the size; a blur; and a screenshot-like resize and save. Halving and then saving at quality 75 was found in 3 of 4 photos at the setting chosen.
- **What it doesn't survive:** crops, flips and rotations, which move the pattern out of place, and anyone who knows the method and sets out to remove it.
- **Flat pictures**, such as charts, diagrams and screenshots, have too little detail to hide a watermark that lasts. They go out with the record and manifest, and `X-AIApp-Provenance-Watermark: too-smooth`. Pictures under 64 × 64 pixels go out as they are.
- Responses carry `X-AIApp-Provenance-Watermark: embedded` when it went in, and `failed` when it couldn't (then, with `required: true`, the content is refused).
- It needs numpy and Pillow in the server's Python. The container image has them. Elsewhere: `pip install numpy pillow`.

## The record

```
X-AIApp-Provenance: eyJ2IjoxLCJnZW5lcmF0b3IiOi...Ifx0.MEUCIQ...
```

The record is base64url JSON, a dot, and a base64url ES256 signature (r‖s) over the SHA-256 of that JSON:

```json
{"v": 1, "generator": "AI App Server 4.5.0", "app": "hr", "route": "/chat", "invocation_id": "3f9c0d6a1b2e4f5a6b7c8d9e",
 "time": "2026-12-19T10:21:07Z", "content_type": "application/json", "sha256": "…", "size": 412,
 "c2pa": false, "ai_generated": true, "key": "2b463c0cda391e2e"}
```

`sha256` is the hash of the exact bytes sent. The invocation id leads to the audit record of the call: its models, its sources and who asked.

Apps with [zero retention](data-lifecycle.md#zero-retention) still get the header, but the server keeps no record. They can be checked only with the header.

## Check content

**Anyone**, with no key, through the server's own address:

```bash
curl -X POST https://ai.example.com/provenance/verify \
  -H "Content-Type: image/png" --data-binary @chart.png
```

```json
{"sha256": "…", "made_here": true, "from": "kept",
 "record": {"app": "reports", "route": "/chart", "invocation_id": "…", "c2pa": true, …},
 "c2pa": {"found": true, "state": "Trusted", "trusted": true, "ai_generated": true, "signer": "AI App Server (host)", …}}
```

Send the content exactly as it came, and its `X-AIApp-Provenance` header if you have it. `made_here` is true when the server signed a record for these exact bytes, or the embedded C2PA manifest is intact and signed with the server's certificate. The endpoint runs two checks at a time, and anyone who has the content learns which app made it.

**In Admin**, open **Content provenance** (in Governance) and choose a file. **From the command line**:

```bash
aiapp provenance                       # the certificate, and the apps that mark
aiapp provenance verify chart.png      # was it made here?
aiapp provenance verify answer.json --record "$TOKEN"
```

**In code**, from the browser client: `client.provenance.verify(blob)`, or `ConsoleClient.verifyContent`.

**With C2PA tools.** Any C2PA tool reads the manifest, such as `c2patool` or the [Content Credentials verify site](https://contentcredentials.org/verify). With the certificate the server makes, they show the manifest and that it is intact, but name the signer as unknown. That is because only your server trusts its CA.

## The certificate

On first start, the server makes a CA and a signing certificate it issues (ECDSA P-256, as C2PA's ES256 needs). They are kept in the data folder, under `provenance/`. `GET /.well-known/aiapp-provenance` publishes the certificate chain, so others can check records offline.

To have C2PA tools name your organization, use a certificate from a CA on the [C2PA trust list](https://opensource.contentauthenticity.org/docs/conformance/trust-lists/). Set it in Admin's Settings, under Security, or as flags:

```bash
aiapp serve --provenance-cert chain.pem --provenance-key key.pem
```

The chain starts with the signing certificate. The key is an ECDSA P-256 key, and it must match the certificate.

## In code

The app's responses are marked on their way out. To mark content a handler keeps or sends another way, such as a picture it saves:

=== "Python"

    ```python
    marked = await app.provenance.mark(png, "image/png", title="Sales by region")
    await app.files.put("chart.png", marked.data)      # with its C2PA manifest
    marked.record                                       # the signed record
    ```

=== "JavaScript"

    ```javascript
    const marked = await app.provenance.mark(png, "image/png", { title: "Sales by region" });
    await app.files.put("chart.png", marked.data);
    ```

`mark` needs `provenance:` in ai-app.yaml. Content already marked here goes out unchanged when an app sends it again, with the record it was given. It isn't marked twice.

## Not done yet

- Watermarks hidden in sound and video. Audio and video carry the C2PA manifest and the record only.
- A watermark that survives crops, flips and rotations, and one that names the answer a picture came from.
- C2PA manifests in other document formats, such as EPUB and OpenDocument, which the library writes but which haven't been checked to round-trip here.
- Pages that people changed after the model made them. Only the page as the model made it is marked; who changed what is in the audit log.
