# Your fine-tuned model, from your bucket

> **Needs AI App Server 4.4.0**, which isn't released yet.

Your team fine-tuned a LoRA adapter so replies sound like yours, and keeps it, with the model it is for, in an S3 or Azure bucket. The server pulls both from the bucket and checks them against their checksums. It then runs the model with the adapter on its own CPU through llama.cpp, so no message leaves the machine. The app asks for `chat`, and `gateway.yaml` decides that `chat` is the local model with the adapter.

| | |
|---|---|
| `ai-app.yaml` | the app: `/draft`, using the logical model `chat` |
| `handlers.py` | drafts a reply to a customer message |
| `gateway.yaml` | the server's side: the local model with the adapter, and the same model without it |
| `tests/` | tests: `aiapp test` |

Guide: [Local models → From a cloud bucket](https://sandaal.github.io/ai-app-server/install/local-models/#buckets) and [Versions and adapters](https://sandaal.github.io/ai-app-server/install/local-models/#adapters) (on the docs site from 4.4.0).

## Run it

1. Give the server read access to the bucket, as [secrets](https://sandaal.github.io/ai-app-server/operate/secrets/):

   ```bash
   aiapp secret set AWS_ACCESS_KEY_ID          # S3; for Azure Blob Storage: AZURE_STORAGE_KEY
   aiapp secret set AWS_SECRET_ACCESS_KEY
   ```

2. Pull the model and the adapter. Each is checked against its SHA-256 before it is used, and `aiapp model hash FILE` gives the checksum of your copy:

   ```bash
   aiapp model pull qwen2.5-1.5b-instruct                     # from the catalog
   aiapp model pull support-lora --url s3://your-bucket/adapters/support-lora.gguf --sha256 … --base qwen2.5-1.5b-instruct --version 7
   # or: --url azblob://ACCOUNT/CONTAINER/adapters/support-lora.gguf
   ```

3. Copy `gateway.yaml` into the server's data folder (or merge it into yours), then reload and deploy:

   ```bash
   aiapp gateway reload
   aiapp deploy
   curl -X POST -d '{"message":"My order arrived damaged."}' http://127.0.0.1:8080/apps/adapter-from-bucket/draft
   ```

`aiapp model list` shows both, with the version, what the adapter is for and where each came from. Admin's **Local models** page shows the same and can download from a bucket too.

## What an adapter changes: a live run

The adapter has to be trained for its base model: the server refuses an adapter made for another model. To see the mechanism without training anything, we used llama.cpp's own test models. One is a tiny Llama trained to continue Carl Sagan's *Pale Blue Dot*. The other is an adapter for it, trained on a song.

We uploaded both to an Azure Blob Storage account and pulled them with `azblob://`. Then we ran the model twice, with and without the adapter:

```bash
aiapp model pull tiny --url azblob://ACCOUNT/models/tiny/tiny-base.gguf --sha256 94f9d6c7…
# Pulled tiny (72.9 MB, sha256 verified).
aiapp model pull tiny-song --url azblob://ACCOUNT/models/tiny/tiny-song-lora.gguf --sha256 6a05dc30… --base tiny --version 1
# Pulled tiny-song (18.3 MB, sha256 verified).
# It is an adapter for tiny. Use it in gateway.yaml:
#   local:
#     tiny-song: { engine: llama.cpp, model: tiny, adapters: [tiny-song] }
```

Asked to continue "I see a little silhouetto":

| Local model | Wrote |
|---|---|
| `tiny` | love every and, and their everyone,,. saint,, and, being in and species a love species and species |
| `tiny-song` (with the adapter) | of a man / Scaramouche, Scaramouche, will you do the Fandango? / Thunderbolt |

## Change it

- **Another bucket:** `AWS_ENDPOINT_URL_S3` points at MinIO or another S3-compatible store, and `AZURE_STORAGE_BLOB_ENDPOINT` at another Azure endpoint.
- **A new adapter version:** pull it under the same name with the new checksum and `--version`, then `aiapp gateway reload`.
- **Many servers:** with a [fleet](https://sandaal.github.io/ai-app-server/operate/fleet/), pull on the hub. Its sites get the model and the adapter, with their versions, at their next sync.
- **vLLM on a GPU:** set `engine: vllm` with `gpus: 1`. vLLM serves each adapter as a model name of its own.
