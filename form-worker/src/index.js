// Form handler for logitrade.md.
// The site's forms (contact, producers, shop-owner and careers pages) post here as normal HTML forms.
// We verify the Turnstile token, drop honeypot hits, email the message to the office,
// send the visitor a short confirmation in their language and redirect back to the site.

const LOCALES = { ro: '', en: '/en', ru: '/ru' };
const LIMITS = {
  firstName: 80,
  lastName: 80,
  email: 200,
  company: 160,
  phone: 40,
  products: 300,
  town: 120,
  position: 160,
  message: 5000,
};
/** Which page each form lives on, for error redirects. */
const PAGES = { contact: 'contact', partner: 'partners', shop: 'shops', job: 'careers' };

/** CV upload on the careers form: PDF, Word or a photo, at most 5 MB. */
const CV_MAX_BYTES = 5 * 1024 * 1024;
const CV_TYPES = ['pdf', 'doc', 'docx', 'odt', 'rtf', 'jpg', 'jpeg', 'png', 'heic', 'webp'];

function toBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/** Confirmation email sent to the visitor. It never repeats what they typed,
 *  so the form can't be used to send someone else arbitrary text. */
const CONFIRM = {
  ro: {
    subject: 'Am primit mesajul dumneavoastră | Logitrade Group',
    hello: (name) => `Bună ziua, ${name},`,
    body: [
      'Vă mulțumim că ne-ați scris. Am primit mesajul dumneavoastră și vă vom răspunde în cel mult o zi lucrătoare.',
      'Dacă doriți să adăugați ceva, răspundeți direct la acest email.',
    ],
    sign: 'Cu stimă,\nEchipa Logitrade Group',
  },
  en: {
    subject: 'We received your message | Logitrade Group',
    hello: (name) => `Hello ${name},`,
    body: [
      'Thank you for writing to us. We have received your message and will reply within one business day.',
      'If you would like to add anything, just reply to this email.',
    ],
    sign: 'Kind regards,\nThe Logitrade Group team',
  },
  ru: {
    subject: 'Мы получили ваше сообщение | Logitrade Group',
    hello: (name) => `Здравствуйте, ${name}!`,
    body: [
      'Спасибо, что написали нам. Мы получили ваше сообщение и ответим в течение одного рабочего дня.',
      'Если хотите что-то добавить, просто ответьте на это письмо.',
    ],
    sign: 'С уважением,\nкоманда Logitrade Group',
  },
};

const escapeHtml = (s) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function confirmation(lang, firstName, site) {
  const c = CONFIRM[lang] ?? CONFIRM.ro;
  const paragraphs = [c.hello(firstName), ...c.body, c.sign];
  const text = `${paragraphs.join('\n\n')}\n\n${site}`;
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f4f6fa;font-family:Arial,Helvetica,sans-serif;color:#17264d">
<div style="max-width:560px;margin:0 auto;background:#fff;border-radius:12px;overflow:hidden;border:1px solid #e3e7ef">
<div style="background:#17264d;border-bottom:4px solid #80141b;padding:18px 24px;color:#fff;font-size:20px;font-weight:bold;letter-spacing:.5px">Logitrade Group</div>
<div style="padding:24px;font-size:15px;line-height:1.55">
${paragraphs.map((p) => `<p style="margin:0 0 14px">${escapeHtml(p).replace(/\n/g, '<br>')}</p>`).join('\n')}
</div>
<div style="padding:14px 24px;border-top:1px solid #e3e7ef;font-size:13px;color:#5b6474"><a href="${site}" style="color:#80141b">${site.replace(/^https:\/\//, '')}</a></div>
</div></body></html>`;
  return { subject: c.subject, text, html };
}

async function sendEmail(env, payload) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.FROM_EMAIL, ...payload }),
  }).catch(() => null);
  return Boolean(res && res.ok);
}

/** Hostnames the Turnstile widget is allowed to be solved on. */
const TURNSTILE_HOSTS = ['logitrade.md', 'www.logitrade.md'];

/** Server-side Turnstile check (siteverify). Fails closed: a missing secret, a
 *  missing token, a network error or a token issued on another site all reject. */
async function verifyTurnstile(env, form, request) {
  if (!env.TURNSTILE_SECRET) return { ok: false, reason: 'missing-secret' };
  const token = String(form.get('cf-turnstile-response') ?? '');
  if (!token || token.length > 2048) return { ok: false, reason: 'missing-token' };

  const body = new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token });
  const ip = request.headers.get('CF-Connecting-IP');
  if (ip) body.set('remoteip', ip);

  const result = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body })
    .then((r) => r.json())
    .catch(() => null);
  if (!result) return { ok: false, reason: 'siteverify-unreachable' };
  if (!result.success) return { ok: false, reason: (result['error-codes'] ?? []).join(',') || 'failed' };
  if (!TURNSTILE_HOSTS.includes(result.hostname)) return { ok: false, reason: `hostname:${result.hostname}` };
  return { ok: true };
}

export default {
  async fetch(request, env, ctx) {
    if (request.method !== 'POST') {
      return new Response('Method not allowed', { status: 405, headers: { Allow: 'POST' } });
    }

    let form;
    try {
      form = await request.formData();
    } catch {
      return new Response('Bad request', { status: 400 });
    }

    const lang = String(form.get('lang') ?? 'ro');
    const prefix = LOCALES[lang] ?? '';
    const topic = Object.hasOwn(PAGES, form.get('topic')) ? form.get('topic') : 'contact';
    const to = (page, query = '') => Response.redirect(`${env.SITE_URL}${prefix}/${page}/${query}`, 303);
    const fail = (reason) => to(PAGES[topic], `?form=${reason}#form`);

    // Honeypot: real people never see or fill this field. Pretend it worked.
    if (form.get('website')) return to('thanks');

    const verify = await verifyTurnstile(env, form, request);
    if (!verify.ok) {
      console.log(JSON.stringify({ turnstile: 'rejected', topic, reason: verify.reason }));
      return fail('captcha');
    }

    const f = {};
    for (const [key, max] of Object.entries(LIMITS)) {
      f[key] = String(form.get(key) ?? '').trim().slice(0, max);
    }
    const oneLine = (s) => s.replace(/[\r\n]+/g, ' ');
    const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email);
    const phoneOk = (f.phone.match(/\d/g) ?? []).length >= 6;
    // Shop owners often have no email: they leave a phone number and the shop's
    // name and town instead. The other forms need a name, an email and a message.
    // Job applicants likewise only need a name, phone and position.
    const valid =
      topic === 'shop'
        ? Boolean(f.firstName && f.company && f.town && phoneOk && (!f.email || emailOk))
        : topic === 'job'
          ? Boolean(f.firstName && f.position && phoneOk && (!f.email || emailOk))
          : Boolean(f.firstName && f.lastName && f.message && emailOk && (topic !== 'partner' || f.company));
    if (!valid) return fail('invalid');

    // Optional CV, sent to the office as an email attachment.
    const attachments = [];
    const cv = topic === 'job' ? form.get('cv') : null;
    if (cv && typeof cv === 'object' && cv.size > 0) {
      const ext = String(cv.name ?? '').split('.').pop().toLowerCase();
      if (cv.size > CV_MAX_BYTES || !CV_TYPES.includes(ext)) return fail('file');
      const safeName = `CV ${f.firstName}`.replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 60) || 'CV';
      attachments.push({ filename: `${safeName}.${ext}`, content: toBase64(await cv.arrayBuffer()) });
    }

    const heading = {
      contact: 'Mesaj din formularul de contact',
      partner: 'Cerere de parteneriat (pagina „Pentru producători”)',
      shop: 'Cerere de vizită a agentului (pagina „Pentru magazine”)',
      job: 'Candidatură pentru un post (pagina „Cariere”)',
    }[topic];
    const text = [
      heading,
      '',
      `Nume: ${`${f.firstName} ${f.lastName}`.trim()}`,
      `Email: ${f.email || '-'}`,
      `Telefon: ${f.phone || '-'}`,
      ...(topic === 'job' ? [] : [`${topic === 'shop' ? 'Magazin' : 'Companie'}: ${f.company || '-'}`]),
      ...(topic === 'job' ? [`Post: ${f.position}`, `Localitate: ${f.town || '-'}`, `CV atașat: ${attachments.length ? 'da' : 'nu'}`] : []),
      ...(topic === 'shop' ? [`Localitate: ${f.town}`] : []),
      ...(topic === 'partner' ? [`Produse: ${f.products || '-'}`] : []),
      `Limba site-ului: ${LOCALES[lang] === undefined ? 'ro' : lang}`,
      '',
      f.message || '(fără mesaj)',
    ].join('\n');

    const subject = {
      contact: `Mesaj nou de pe site: ${f.firstName} ${f.lastName}`,
      partner: `Cerere de parteneriat: ${f.company} (${f.firstName} ${f.lastName})`,
      shop: `Magazin nou: ${f.company}, ${f.town} (${f.phone})`,
      job: `Candidat: ${f.position}, ${`${f.firstName} ${f.lastName}`.trim()} (${f.phone})`,
    }[topic];

    const ok = await sendEmail(env, {
      to: [env.TO_EMAIL],
      ...(f.email ? { reply_to: f.email } : {}),
      subject: oneLine(subject),
      text,
      ...(attachments.length ? { attachments } : {}),
    });
    if (!ok) return fail('error');

    // Confirmation to the visitor; a failure here must not lose the message above.
    if (f.email) {
      const c = confirmation(lang, oneLine(f.firstName), env.SITE_URL + prefix + '/');
      const confirm = sendEmail(env, { to: [f.email], reply_to: env.TO_EMAIL, ...c });
      if (ctx && ctx.waitUntil) ctx.waitUntil(confirm);
      else await confirm;
    }

    return to('thanks');
  },
};
