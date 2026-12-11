# Signup and Forms

Read when the problem is a signup or registration flow, a checkout form, or any lead, contact, demo, quote or survey form. A page review without a form problem does not need it.

## Which fields

- **Every field costs completions.** For each one ask: is it needed before first use, can it be collected later, can it be inferred? Needed: an email address or phone number, and a password or a passwordless method. Often needed: a name. Usually deferrable: company, role, team size, phone, address. Ask which fields are actually used afterwards and delete the rest.
- **Value before registration** where the product allows it: let the visitor try first and create the account afterwards. For a store, guest checkout is the default and the account is offered after the purchase.
- Name: one field by default; split first and last only when personalization needs it. Phone: optional where possible; when required, say why, format it automatically and handle country codes. Company: autocomplete, enrich after submission, or infer from the email domain. Role: a dropdown when the category matters, free text when titles vary; often optional. Message: optional.
- Choices: fewer than five options are radio buttons, not a dropdown; long lists are searchable and end with "other" plus a text field.

## One step or several

- One step for three fields or fewer, simple consumer products and high-intent traffic. A registration flow moves to steps beyond three or four fields, a general form beyond five or six; then show progress, ask the easy questions first, allow going back, and keep the data on refresh.
- Order from easy to hard, with sensitive fields (phone, company size) last. One column; only short related fields such as first and last name sit side by side. A long lead form asks in stages: email, then name and company, then qualifying questions, then contact preference.
- When the form is already only an email and a password and still converts poorly, look outside it: the value proposition before the form, a "no card required" line if true, a privacy assurance, a testimonial beside it, the password rules, the button text and the error handling.

## Field behaviour

- **Email**: one field with no confirmation field, validated in line, with common typos caught ("gmial.com").
- **Password**: requirements visible before the first failure and updated while typing, a show toggle, pasting allowed, a strength meter instead of rigid composition rules.
- **Social sign-in** placed prominently: Google, Apple or Facebook for consumers; Google, Microsoft or single sign-on for business users. Whether a platform obliges an app to offer a particular sign-in option is taken from that platform's current rules.
- **Labels stay visible**; a placeholder shows an example only, because it disappears on typing.
- **Email verification can wait.** Let the user into the product while it is pending, with resend, a "check your spam folder" hint and a way to change the address.
- **Mobile**: touch targets of about 44 points or more, the right keyboard per field, autofill, a single column, a call to action that stays in view, and a test on a real device.

## Button and states

The button names the action and what the visitor gets ("Get my quote", "Download the guide") and sits directly under the last field. After the click all three states exist: loading (button disabled, progress shown), success (what happens next), error (a clear message, focus on the first field in error, a summary when several are wrong, everything typed kept; "this email is already registered" offers the way back in).

Near the form: a privacy line, security marks when sensitive data is collected, a testimonial, the expected response time, and how long the form takes. Promises such as "no credit card required" appear only when true.

## Forms by purpose

| Form | Minimum | Notes |
| --- | --- | --- |
| contact | email or name, and a message | phone optional; state the response time and another way to reach the business |
| demo request | name, email, company | phone optional with a preferred contact method; one question about the use case; an embedded calendar raises attendance |
| quote | staged, easy first | let a long one be saved and resumed |
| survey | one question per screen, progress shown | skip logic for irrelevant questions |

## Measure

Start rate, completion rate, drop-off per field, time to complete, error rate per field, mobile against desktop, share using social sign-in.
