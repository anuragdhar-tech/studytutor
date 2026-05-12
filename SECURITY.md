# Security Policy

## Supported versions

StudyTutor is a personal open-source project. Security fixes are applied to the latest version on `main` only.

| Version | Supported |
|---|---|
| Latest (`main`) | ✅ |
| Older commits | ❌ |

## Scope

The following are in scope for security reports:

- Authentication bypass on the `/library` ingest endpoint
- API key or secret exposure through the frontend or API responses
- Supabase service role key leakage
- Server-side injection vulnerabilities in the query or ingest pipeline
- Any vulnerability that could allow a third party to read, modify, or delete documents from another user's knowledge base

The following are **out of scope:**

- Vulnerabilities requiring physical access to the host machine
- Social engineering attacks
- Issues in third-party services (Supabase, OpenAI, Vercel) — report those directly to the relevant vendor
- The absence of multi-user authentication (this is an intentional design decision for a personal tool — see README)

## Reporting a vulnerability

**Please do not open a public GitHub issue for security vulnerabilities.** Public disclosure before a fix is available puts all users at risk.

To report a vulnerability privately:

1. Go to the [GitHub Security Advisories](https://github.com/YOUR_USERNAME/studytutor/security/advisories/new) page for this repo
2. Click "Report a vulnerability"
3. Fill in the details: what you found, how to reproduce it, and the potential impact

Alternatively, contact the maintainer directly via GitHub ([@YOUR_USERNAME](https://github.com/YOUR_USERNAME)).

## What to expect

- **Acknowledgement** within 5 business days
- **Assessment** (confirmed / not confirmed) within 10 business days
- **Fix or mitigation** published as soon as practicable, depending on severity
- **Credit** in the release notes if you would like to be acknowledged

## Keeping your deployment secure

If you are running your own instance of StudyTutor:

- **Never commit `.env.local`** — it contains your OpenAI API key and Supabase service role key
- **Set a strong `INGEST_PASSWORD`** — the library page has no rate limiting
- **Keep your Vercel URL private** — the `/api/query` endpoint has no authentication and will use your OpenAI credits if called by others
- **Set an OpenAI usage limit** — go to platform.openai.com → Billing → Usage limits and set a monthly cap
- **Rotate keys immediately** if you suspect exposure — OpenAI and Supabase both support key rotation without downtime
