# Law, consent and mailbox-provider rules

Read before a sequence goes live, and whenever complaints, bounces or delivery problems appear. Laws decide whether the email may be sent at all; mailbox-provider rules decide whether it arrives.

## United States: CAN-SPAM

For commercial email to recipients in the United States, the FTC's CAN-SPAM compliance guide requires: accurate "From", "To" and routing information; a subject line that is not deceptive; identification of the message as an advertisement; a valid physical postal address; a clear way to opt out that works for at least 30 days after sending; opt-outs honoured within 10 business days, with no fee and no information demanded beyond the email address; and responsibility for anything a third party sends on the sender's behalf. There is no exception for business-to-business email. Transactional and relationship messages are exempt from most of it. Penalties are counted per email; take the current amount from the FTC guide.

## Other countries

Other countries have their own rules, including on whether prior consent is needed and whether existing customers are an exception; they were not verified here. Before a sequence goes live, the user checks the law where the recipients are (for example the ICO's guidance on PECR in the UK, the CRTC's guidance on CASL in Canada, the national data-protection or consumer authority in an EU country). Every draft carries an unsubscribe line and a postal-address placeholder.

## Mailbox-provider rules

These are delivery conditions set by the providers, not laws; a sequence that ignores them is filtered or rejected however good the copy is.

- **Gmail** (email sender guidelines and FAQ): every sender authenticates with SPF or DKIM, has valid forward and reverse DNS, uses TLS and keeps the spam rate reported in Postmaster Tools below 0.3%, with Google advising below 0.1%. A sender that has once sent more than 5,000 messages a day to Gmail accounts is permanently a bulk sender and must also have SPF and DKIM, a DMARC record (policy may be `none`) aligned with the From domain, and, for marketing and subscribed mail, one-click unsubscribe through the `List-Unsubscribe` and `List-Unsubscribe-Post` headers plus a visible unsubscribe link in the body. Google expects unsubscribes to be honoured within 48 hours.
- **Outlook.com** (Microsoft's announcement for high-volume senders, enforced from May 2025): domains sending more than 5,000 messages a day must pass SPF and DKIM and publish DMARC of at least `p=none` aligned with one of them; non-compliant mail is rejected.
- Other providers publish similar rules; take current thresholds from each provider's sender page. Authentication and unsubscribe headers are set in the user's sending tool and DNS, so the build order lists them as checks for the user.
