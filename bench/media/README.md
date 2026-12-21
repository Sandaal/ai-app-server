# Charts, pictures and recordings in search

`set/` holds 10 documents and 27 questions whose answers are known (`set/questions.json`):

- **9 charts.** 5 picture files (a bar chart, a line chart, a pie chart, a horizontal bar chart and a flow diagram). 3 charts drawn in a PDF, with a page of text before them. 1 chart pictured in a Word file.
- **3 recordings.** Spoken by a speech synthesizer, each fact at a known second, 2 to 3 minutes each.

`make_set.py` makes the set again (matplotlib, espeak-ng, ffmpeg).

`run.sh` deploys an app with `media: {pictures: chat, recordings: speech}` on a real server, waits for indexing, then asks every question: hybrid search for 3 passages, then the knowledge-chat prompt. Each question is scored three ways:

| Measure | Passes when |
|---|---|
| Right passage in the top 3 | A hit is from the right document, on the right page (PDF) or covering the right second (recordings, ±5 s) |
| Fact in the index | The document's indexed text (description or transcript) holds the answer |
| Right answer | The model's answer holds the answer |

```bash
AZURE_OPENAI_ENDPOINT=https://... AZURE_OPENAI_API_KEY=... bash bench/media/run.sh
BASELINE=1 ...   # the same app without media:, for comparison
```

## Results, 2026-12-18

Models: Azure OpenAI gpt-5.4-mini (describes pictures and answers), whisper (transcribes), text-embedding-3-small.

| Set | Questions | Right passage in the top 3 | Fact in the index | Right answer | Without `media:` |
|---|---|---|---|---|---|
| Charts | 18 | 18 | 18 | 18 | 4 |
| Recordings | 9 | 9 | 8 | 8 | 0 |
| All | 27 | 27 | 26 | 26 | 4 |

Every answer and its link: [results-2026-12-18.md](results-2026-12-18.md).

- **Every chart question was answered right.** The vision model read values off bars, lines, a pie and a flow diagram, including labels such as "over $5,000".
- **The one miss is the recording.** The synthesizer says "Priya" so that whisper wrote "PREA". Search still found the right minute, but the answer has the wrong name. A real voice should do better; names that are hard to hear are worth checking.
- **Without `media:`** only the PDF's text layer and the Word file's sentence are searchable. The 4 right answers all come from the PDF, whose chart labels are text. Picture files and recordings aren't indexed at all.
- **Every recording hit links to its second**, such as `…/_sources/HASH#t=88`, and every PDF hit to its page (`#page=3`).
- **Indexing time:** the 10 documents took 21 seconds, with 9 pictures described and 3 recordings transcribed.
- **Whisper on Azure's Standard tier allows 3 calls a minute** at most. Indexing waits and tries again when a deployment is busy, as long as the provider asks, up to 90 seconds a wait.
- **An earlier run found a gap.** Simple drawn charts (5 bars, a line of 4 points) went undetected in PDFs, so only 1 of the 3 PDF charts was described. Detection now counts painted shapes as well as path segments. A text page paints about 1 shape, these charts 17 to 28.
