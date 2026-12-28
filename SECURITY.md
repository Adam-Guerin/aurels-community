# Reporting security issues

Use the repository's **Security → Report a vulnerability** private reporting form when it is available. If the form is unavailable, use an existing private channel with an Aurels maintainer to arrange a confidential report. Keep sensitive details out of public issues.

Include the revision, affected execution boundary, expected and observed behavior, a minimal synthetic test description and suggested mitigation if known. Remove production credentials, customer data and raw agent transcripts from attachments.

The local CRM example covers actions routed through registered handlers with synthetic state. The Community control plane covers clients that authenticate as registered agents and claim authorizations before executing. Tell us which path you exercised and where the provider credentials and tool dispatch were controlled.
