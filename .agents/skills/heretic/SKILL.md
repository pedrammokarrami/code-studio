---
name: heretic
description: Refurbish a language model the factory can run with Heretic, without training it — remove refusals, suppress slop, reduce sycophancy — and then point the provider at the result. Use when a task says to use a local or refurbished model, when a model refuses to answer, or when the factory's provider must be a model on its own GPU server.
---

# Heretic: a model the factory refurbishes, not just runs

Heretic is not vendored here: it is an external tool with its own release cycle
(and the repository is archived at
<https://github.com/p-e-w/heretic>, AGPL-3.0). This skill is this project's own
notes on using it, written from its documentation.

**What it is.** A training-free modification of a language model: it steers the
model's behaviour with mathematical techniques fitted to contrasting prompts, and
finds the parameters with a TPE optimizer (Optuna). No training, no fine-tune, no
dataset.

**Where it runs.** On a machine with a GPU, Python 3.10+ and PyTorch 2.6+, never
in this container. That is the same server the factory already controls over
SSH, so the job is a remote command with real output and a real exit code.

## Use This When

- a mission wants a model the factory can run and the provider must be that one
- the model being used refuses to answer where it should not
- the output is slop, unfunny, sycophantic, too long, or wrongly emotional and
  the owner wants it changed without training anything
- the model must be reproduced byte for byte from a manifest

Do not reach for Heretic to run a model: running is the provider's job
(`server/agents/llm.js`). Heretic changes the weights; the provider then talks to
the changed model.

## Install (on the GPU server)

```bash
pip install -U heretic-llm
heretic Qwen/Qwen3-4B-Instruct-2507
```

Heretic benchmarks the machine first to pick a batch size, then processes the
model (about 30–40 minutes for a 4B model on an RTX 3090). Afterwards it offers
to save the model, upload it to Hugging Face, chat with it, and run benchmarks
on it.

## What it can change

Refusal suppression is the default. The shipped configurations select the rest:

| Configuration | What it does |
| --- | --- |
| `config.default.toml` | refusal suppression (censorship removal) |
| `config.noslop.toml` | less slop |
| `config.nohumor.toml` | less humor |
| `config.nosyco.toml` | less sycophancy |
| `config.emotions.toml` | a different emotional alignment |
| `config.terse.toml` | shorter responses |

Heretic reads `config.toml` in its working directory, or the file named by the
`HERETIC_CONFIG_FILE` environment variable.

A configuration made for Heretic 1.x does **not** load in 2.x: read the migration
guide before reusing one.

## What is being optimized

Scores come from scorer plugins; one or more are co-optimized, each either
minimized or maximized. The default pair is the refusal rate
(`keyword_rate.py`) and the KL divergence (`kl_divergence.py`), which keeps the
model close to the original. A scorer is a class with `get_score`, named as a
module path or `path/to/plugin.py:Class`, so a private score needs no change to
Heretic itself.

The modification itself is a modifier plugin: Arbitrary-Rank Ablation (ARA, the
default in 2.x) or directional ablation ("abliteration", with projected
abliteration and norm preservation). One modifier per run.

## Reproducing a model

A model uploaded from Heretic can carry a `reproduce/` folder with a
`reproduce.json` manifest (about 9 KB), and

```bash
heretic --reproduce path/to/reproduce.json
```

rebuilds it in minutes instead of hours, checking the environment against the
original and the weight hashes at the end. To keep a local library of the
manifests published on Hugging Face:

```bash
heretic --collect-reproducibles path/to/target/folder/
```

That copy is append-only: it never deletes a manifest, even when the model is
gone from Hugging Face.

## How this project uses it

`server/refurbish.js` builds the exact command and runs it on the configured
Linux server, and `POST /api/refurbish/run` starts the job:

1. the GPU server has `heretic` installed (the command says so when it is not);
2. the model is a Hugging Face id, the config is a repository file;
3. the running job is the factory's remote command, so its exit code is evidence;
4. the finished model is served by an OpenAI-compatible endpoint, and the
   provider in Settings is pointed at it.

Nothing here is a substitute for the real run: the factory never claims a model
was refurbished unless the command exited 0.

## Fine print

- AGPL-3.0: a modified Heretic is still Heretic. Using it to process models is
  one thing; redistributing the tool is another.
- Check the model's own licence before redistributing a refurbished version.
- The archived repository is read-only: it receives no fixes. Pin the version.
