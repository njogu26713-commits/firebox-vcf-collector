# Email delivery on Railway

Railway Free, Trial, and Hobby plans block outbound SMTP. Firebox can use Resend’s HTTPS email API instead; it uses normal outbound HTTPS and does not require SMTP ports. When `RESEND_API_KEY` is configured, Firebox uses Resend for both owner completion alerts and the owner-triggered VCF attachment email. SMTP remains available as a fallback on hosts/plans that permit it.

## Configure Resend

1. Create a Resend account and add a sending domain you control. Verify it by adding the DNS records Resend provides. A Gmail address such as `@gmail.com` is not a domain you control and cannot be used as the verified sender domain.
2. Create a Resend API key with permission to send email.
3. In Railway, open the Firebox service, choose **Variables**, and add:
   - `RESEND_API_KEY`: the private API key from Resend.
   - `RESEND_FROM`: a sender on the verified domain, for example `Firebox VCF <alerts@mail.yourdomain.com>`.
4. Apply the variable changes and redeploy the Railway service.
5. Once deployed, open a completed campaign as its owner and click **Email VCF to participants**. The owner completion alert is sent when a campaign reaches its target; the VCF attachment is sent only when the owner presses that button.

Do not put the API key in frontend code, commit it to GitHub, or paste it into source files. Do not use `SMTP_USER` or `SMTP_PASS` for the Resend API. When `RESEND_API_KEY` is present, Resend takes precedence over SMTP.

## Troubleshooting

- If Firebox says email delivery is not configured, verify that both `RESEND_API_KEY` and `RESEND_FROM` are set on the Railway service running the API, then redeploy.
- If Resend rejects a sender, verify the domain in Resend and ensure `RESEND_FROM` uses that domain.
- Check the Resend dashboard’s Emails/Logs page for delivery or rejection details. The app logs the HTTP status but does not log the API key or provider response body.

## References

- [Railway outbound networking](https://docs.railway.com/networking/outbound-networking)
- [Resend send-email API](https://resend.com/docs/api-reference/emails/send-email)
- [Resend attachment guide](https://resend.com/docs/dashboard/emails/attachments)
- [Resend verified domains](https://resend.com/docs/dashboard/domains/introduction)
