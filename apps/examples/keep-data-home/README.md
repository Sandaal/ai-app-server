# Keep personal data home

> **Needs AI App Server 4.4.0**, which isn't released yet.

An HR assistant whose model calls stay on your own machines when they hold personal data. Calls without it may use a hosted model when the local one is busy. The app doesn't decide this: the server checks every model call before it leaves.

| The question | Where it's answered |
|---|---|
| "How many vacation days do I get?" | Home, or the cloud when home is busy |
| "Is Maria Gonzalez in the office today?" | Home only: a name (`person`) |
| "Send my contract to 1600 Pennsylvania Avenue" | Home only: an address (`location`) |
| "My email is anna.berg@example.com" | Home only: an email address |
| "What is the salary band for level 3?" | Home only: unsure ("salary") |
| `/review`, whatever it holds | Home only: `residency="home"` in the handler |

The app's own system prompt ("You are Ava…") isn't checked for names, so naming the assistant doesn't keep every call home.

Guide: [Data residency](https://sandaal.github.io/ai-app-server/operate/residency/) (names and addresses on the docs site from 4.4.0).

## Run it

1. Merge [gateway.yaml](gateway.yaml) into the server's `gateway.yaml` (in `~/.aiapp/`) and run `aiapp gateway reload`. It runs a small local model with llama.cpp and names a hosted one to burst to.
2. For names and addresses, install Presidio in the server's Python:

   ```bash
   pip install presidio-analyzer presidio-anonymizer
   python -m spacy download en_core_web_sm
   ```

   Without it, calls the patterns let through are kept home, because the server fails closed.
3. Deploy the app, then check a question and send one:

   ```bash
   aiapp deploy
   aiapp residency check keep-data-home chat "Is Maria Gonzalez in the office today?"
   curl -X POST localhost:8080/apps/keep-data-home/ask -H 'Content-Type: application/json' \
     -d '{"question": "How many vacation days do I get?"}'
   aiapp residency          # what was kept home, and why
   ```

## Change it

- **`sensitive:`** adds your own secret terms, as regular expressions.
- **`sensitive_may_use: [home, site]`** lets sensitive calls also go to your other sites.
- **`data: {residency: home}`** in `ai-app.yaml` keeps every call of an app home.
- **A check takes about 40 ms** in our tests, and runs only when the patterns found nothing.
