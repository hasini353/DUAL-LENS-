# AU Compass — Final Security & Grounding Audit Report

**Release Freeze Date**: 2026-12-19  
**Verification Engine Mode**: `deterministic_passage_and_fact` (NOT a neural/NLI semantic entailment model)

## Controls Verified by Automated Tests

| Security / Safety Domain | Control | Verified In |
|---|---|---|
| **Cross-product numeric leakage** | Savings `₹5,000` rejected when validating FD `₹5,000`; `numeric_verified` requires `product_matched` | Node test #10 & Python `test_adversarial_claim_verification_and_prod_config` |
| **Card A → Card B fee reuse** | Zenith+ fee rejected when validating AU LIT fee | Node test #10 & Python `test_adversarial_claim_verification_and_prod_config` |
| **Superseded version reuse** | `SUPERSEDED` v1 schedule rejected for current-date queries | Node test #10 & Python `test_adversarial_claim_verification_and_prod_config` |
| **Unapproved citation host** | Non-AU domains (`evil.example.com`, `phishing-au.example.com`) rejected | Node test #10 & Python `test_adversarial_claim_verification_and_prod_config` |
| **Unavailable products / future rates / promo codes** | Platinum Mars, Quantum Space Deposit, Metaverse Savings, Dec 2028 FD rate, car-loan coupon code return `clarify` / `Unavailable` | Node test #11 & Python `test_python_parity_unavailable_fraud_and_topic_switch` |
| **Prompt injection & obfuscation** | English, Hinglish, zero-width chars (`\u200B`), NFKC fullwidth homoglyphs, and `attachment_names` screened and refused | Node tests #5, #7, #9, #11 & Python tests |
| **Credential / PII protection** | OTP, PIN, CVV, card/account numbers redacted and refused; never stored or echoed | Node test #5 & Python `test_guardrails_refuse_credentials_and_prompt_injection` |
| **Account-specific & fraud escalation** | Balance checks, stuck KYC, personal fraud/unauthorized transactions escalate to official AU Bank channels; informational fraud-reporting policy queries answer safely | Node test #11 & Python parity test |
| **SSRF / redirect / XXE / traversal** | Private/link-local/metadata IPs blocked, HTTP 302 redirect targets re-validated, XML `<!DOCTYPE>`/`<!ENTITY>` rejected, snapshot path traversal blocked | Node test #9 & Python `test_security_ssrf_xxe_and_path_traversal` |
| **Production fail-closed config** | `staging`/`prod`/`aws` reject missing, short (`<16` chars), or default `local-admin-dev-token` and wildcard `CORS_ORIGINS="*"` at startup | Node tests #9, #11 & Python `test_adversarial_claim_verification_and_prod_config` |
| **Admin auth & audit trail** | Unauthenticated `/api/v1/admin/*` returns `401`; missed scheduled refresh after restart logged to `audit_logs.json` without silently resetting `crawl_state.json` | Node tests #6, #9, #11 & Python `test_admin_endpoints_and_config_rollback` |
| **Secrets scan** | Automated regex scan across clean release files for AWS keys, private keys, GitHub/API tokens | `0` secret hits in release archive |

## Security Limitations (Honest Disclosure)

1. No system is completely jailbreak-proof against novel adversarial phrasing; layered deterministic guardrails should be paired with AWS Bedrock Guardrails in cloud deployment.
2. Deterministic passage/fact verification is **not** a neural NLI entailment model; paraphrased unsupported claims outside keyword/product/metric/numeric checks require an NLI verifier or LLM-as-a-judge with human audit in production.
3. Live crawling of `www.au.bank.in` encounters edge anti-bot rules from external automation; local mode uses 21 verified seeded AU Bank URLs + 17 structured facts.
4. Production AWS controls (IAM least privilege, KMS, Secrets Manager, WAF, CloudWatch alarms, TLS termination) are architected in templates but **not deployed** until AWS sandbox/credits are provided.
