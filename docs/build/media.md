# Charts, pictures and recordings

Search can find what a chart, a picture or a recording says. A model that reads images describes pictures, and the charts and diagrams in documents. A speech model writes down recordings, in pieces with their times. Each search result links to the page or the second it came from, so people can check the answer at its source.

## Turn it on

Name two of the app's models in `ai-app.yaml`:

```yaml
models:
  chat:   { provider: azure-openai, deployment: gpt-5.4-mini }   # reads images
  speech: { provider: azure-openai, deployment: whisper }
  embedding: { provider: azure-openai, deployment: text-embedding-3-small }
media:
  pictures: chat        # describes pictures and charts; leave out to skip pictures
  recordings: speech    # writes down recordings; leave out to skip them
  max_pictures: 36      # described per document (the default; at most 180)
  min_picture_kb: 7     # smaller pictures, such as icons and logos, are skipped (the default)
```

In Admin, select the app, then **Charts, pictures and recordings**.

Documents already in the app are read again the next time their source is synced or the app is deployed.

## What is read

| In the sources | How it's read | Model |
|---|---|---|
| Charts in Word and PowerPoint files | Title, kind, and every series with its values, from the file itself | None |
| Pictures in Word and PowerPoint files | Described, once each: a picture used twice is described once | `pictures` |
| PDF pages with a chart or diagram | The page is drawn as a picture and described. Pages of text aren't. | `pictures` |
| Picture files (PNG, JPEG, GIF, WebP) | Described. With [OCR](documents.md#scanned-documents-and-images-ocr), their text is read too. | `pictures` |
| Recordings (MP3, MP4, M4A, WAV, WebM, OGG, FLAC) | Written down in pieces of up to 90 seconds, each with its start and end | `recordings` |

A description reads values off a chart's bars, lines and slices, along with its title, axes and series. A diagram's description gives its parts and how they connect. The description prompt asks the model not to guess values it can't read.

Apps without `media:` skip picture files and recordings. Charts in Word and PowerPoint files are read either way, because they need no model.

## Links to the page or the second

Every piece found in a picture or a recording carries these fields with its search hit, next to `source` and `page`:

| Field | Example | |
|---|---|---|
| `link` | `/apps/hr/_sources/9cc4…d1e1#t=88` | Opens the original: PDFs at `#page=N`, recordings at `#t=SECONDS` |
| `kind` | `picture` or `recording` | What the piece came from |
| `at` | `1:28` | The time in a recording |
| `start`, `end` | `88`, `140` | The piece's seconds |

Every other document's hits carry `link` too, for its first page or its whole text.

The knowledge-chat and customer-support blueprints put `link` and `at` in their citations. Your own handlers get them from `app.vectors.search`:

```python
hits = await app.vectors.search("sources", "marketing budget", k=3)
for h in hits:
    print(h.metadata["source"], h.metadata.get("at") or h.metadata.get("page"), h.metadata["link"])
```

**Opening a link.** `GET /apps/APP/_sources/HASH` returns the original file. The caller needs the same access as the app's other routes: its key, or its sign-in. Ranges are supported, so audio and video players can seek. Each app serves only the documents it indexed itself, so a link from one app doesn't open through another.

An `<a href>` can't send a key. In a web page, fetch the file with the browser client, then open it at its place:

```js
const { file, fragment } = await client.source(citation.link);
player.src = URL.createObjectURL(file) + fragment;   // an <audio> or <video> starts at the second
```

Pages that use the app's sign-in (a session cookie) can link to it directly.

## Cost and limits

- **Each description and transcript is a model call.** Calls count toward the app's use, budget and audit log, like the app's own calls. Give the models a `price:` to see their cost. Whisper is priced per audio minute (`price: {per_minute: 0.006}`).
- **Recordings** are indexed up to 25 MB each, the speech services' limit. Split longer ones.
- **A busy model:** indexing runs in the background, so when a deployment refuses a call because it is busy, indexing waits as long as the provider asks, up to 90 seconds, and tries again.
- **Drawing PDF pages** needs `pdftoppm` (poppler) on the server. The Docker image includes it.
- **The model's provider sees the pictures and recordings**, as it sees the app's other calls. To keep them on your own servers, use a local model that reads images, and a local speech model (`provider: openai-compatible`, such as faster-whisper).

## How well it works

We measured it on 9 charts (picture files, charts drawn in a PDF, a chart in a Word file) and 3 recordings, with 27 questions whose answers are known. The models were Azure OpenAI gpt-5.4-mini and whisper.

| | Questions | Right passage found | Right answer | Without `media:` |
|---|---|---|---|---|
| Charts | 18 | 18 | 18 | 4 |
| Recordings | 9 | 9 | 8 | 0 |

The one wrong answer is a name: the synthesized voice says "Priya" in a way whisper wrote as "PREA". Search still found the right second. Check names and terms that are hard to hear in your own recordings.

To repeat the measurement with your own models, run `bench/media/run.sh` from the repository.

## Related

- [Documents and connectors](documents.md): sources, file types, OCR.
- [Knowledge chat](blueprints.md#knowledge-chat): answers with citations.
- [Models in handlers](handlers.md#models): transcribe a recording from a handler.
