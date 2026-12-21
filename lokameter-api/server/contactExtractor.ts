const BLOCKED_EMAIL_DOMAINS = [
  'example.com',
  'example.org',
  'domain.com',
  'yourdomain.com',
  'email.com',
  'sentry.io',
  'sentry.wixpress.com',
  'wixpress.com',
  'wix.com',
  'squarespace.com',
  'wordpress.org',
  'wordpress.com',
  'w3.org',
  'schema.org',
  'cloudflare.com',
  'googleapis.com',
  'googleusercontent.com',
  'googletagmanager.com',
  'facebook.com',
  'instagram.com',
  'twitter.com',
  'tiktok.com',
  'youtube.com',
  'whatsapp.com',
  'apple.com',
  'adobe.com',
  'gravatar.com',
  'jsdelivr.net',
  'unpkg.com',
];

const NON_CRAWL_PORTAL_HOSTS = [
  'google.com',
  'maps.google.com',
  'goo.gl',
  'facebook.com',
  'fb.com',
  'm.facebook.com',
  'youtube.com',
  'youtu.be',
  'tiktok.com',
  'twitter.com',
  'x.com',
  'gofood.co.id',
  'grab.com',
  'food.grab.com',
  'shopee.co.id',
  'tokopedia.com',
  'blibli.com',
  'bukalapak.com',
  'traveloka.com',
  'tripadvisor.com',
  'zomato.com',
  'pergikuliner.com',
];

function isPrivateOrDisallowedHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (
    h === 'localhost' ||
    h === '127.0.0.1' ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h.endsWith('.localhost')
  ) {
    return true;
  }
  // Block private IPv4 literals (10.x, 172.16-31.x, 192.168.x, 169.254.x)
  const ipv4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
  }
  return false;
}

export function formatIndonesianPhone(raw: string | null | undefined): {
  phone: string | null;
  whatsappUrl: string | null;
} {
  if (!raw) return { phone: null, whatsappUrl: null };
  const trimmed = raw.trim().replace(/^tel:/i, '').replace(/[^\d+\-\s()]/g, '').trim();
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) {
    return { phone: null, whatsappUrl: null };
  }

  // Normalize Indonesian mobile numbers for WhatsApp deep link (08... or 628...)
  let waDigits: string | null = null;
  if (digits.startsWith('628') && digits.length >= 10 && digits.length <= 14) {
    waDigits = digits;
  } else if (digits.startsWith('08') && digits.length >= 10 && digits.length <= 13) {
    waDigits = `62${digits.slice(1)}`;
  }

  return {
    phone: trimmed,
    whatsappUrl: waDigits ? `https://wa.me/${waDigits}` : null,
  };
}

export function extractPhoneFromText(text: string): {
  phone: string | null;
  whatsappUrl: string | null;
} {
  if (!text) return { phone: null, whatsappUrl: null };
  const match = text.match(
    /(?:\+62|62|0)(?:\s*8\d{1,3}[\s.-]?\d{3,4}[\s.-]?\d{3,5}|\s*\(?2\d{1,2}\)?[\s.-]?\d{3,4}[\s.-]?\d{3,5}|\s*\(?\d{2,4}\)?[\s.-]?\d{3,4}[\s.-]?\d{3,4})/
  );
  if (!match) return { phone: null, whatsappUrl: null };
  return formatIndonesianPhone(match[0]);
}

function isValidBusinessEmail(email: string): boolean {
  const lower = email.toLowerCase().trim();
  if (lower.length < 6 || lower.length > 90) return false;
  if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,10}$/.test(lower)) return false;
  if (/\.(png|jpg|jpeg|gif|svg|webp|ico|css|js|woff|woff2|pdf)$/i.test(lower)) return false;
  const domain = lower.split('@')[1] || '';
  if (BLOCKED_EMAIL_DOMAINS.some((bad) => domain === bad || domain.endsWith(`.${bad}`))) {
    return false;
  }
  if (/^(noreply|no-reply|donotreply|mailer-daemon|postmaster|webmaster|root)@/.test(lower)) {
    return false;
  }
  return true;
}

function scoreEmailPriority(email: string): number {
  const local = email.toLowerCase().split('@')[0] || '';
  if (/^(info|halo|hello|contact|kontak|cs|care|admin|marketing|sales|order|booking|reservasi|reservation|partnership|collab|hi)$/.test(local)) {
    return 10;
  }
  if (/^(support|official|business|bisnis|franchise|kemitraan|hr|office)$/.test(local)) {
    return 7;
  }
  return 3;
}

function extractContactsFromHtml(html: string): {
  email: string | null;
  whatsappUrl: string | null;
  instagramUrl: string | null;
  phone: string | null;
  contactPageHref: string | null;
} {
  const emails = new Set<string>();

  // 1. Prioritize explicit mailto: links
  const mailtoRegex = /mailto:([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,10})/gi;
  let m: RegExpExecArray | null;
  while ((m = mailtoRegex.exec(html)) !== null) {
    const candidate = decodeURIComponent(m[1]).trim().toLowerCase();
    if (isValidBusinessEmail(candidate)) emails.add(candidate);
  }

  // 2. Scan visible/structured text for emails
  const stripped = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ');
  const emailRegex = /\b([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,10})\b/g;
  while ((m = emailRegex.exec(stripped)) !== null) {
    const candidate = m[1].trim().toLowerCase();
    if (isValidBusinessEmail(candidate)) emails.add(candidate);
  }

  const bestEmail =
    [...emails].sort((a, b) => scoreEmailPriority(b) - scoreEmailPriority(a))[0] ?? null;

  // 3. Extract WhatsApp links
  let whatsappUrl: string | null = null;
  const waMatch = html.match(
    /https?:\/\/(?:wa\.me\/|api\.whatsapp\.com\/send\?phone=)(\+?\d{9,15})/i
  );
  if (waMatch) {
    const cleanDigits = waMatch[1].replace(/\D/g, '');
    const norm = cleanDigits.startsWith('0') ? `62${cleanDigits.slice(1)}` : cleanDigits;
    whatsappUrl = `https://wa.me/${norm}`;
  }

  // 4. Extract Instagram profile URL
  let instagramUrl: string | null = null;
  const igMatch = html.match(
    /https?:\/\/(?:www\.)?instagram\.com\/([a-zA-Z0-9._]{2,30})\/?(?:["'?\s<>]|$)/i
  );
  if (igMatch) {
    const handle = igMatch[1].toLowerCase();
    if (!['p', 'reel', 'reels', 'explore', 'accounts', 'stories', 'tv', 'direct', 'about'].includes(handle)) {
      instagramUrl = `https://www.instagram.com/${igMatch[1]}`;
    }
  }

  // 5. Extract tel: link if present
  let phone: string | null = null;
  const telMatch = html.match(/href=["']tel:([^"']{8,24})["']/i);
  if (telMatch) {
    const parsed = formatIndonesianPhone(telMatch[1]);
    phone = parsed.phone;
    if (!whatsappUrl && parsed.whatsappUrl) whatsappUrl = parsed.whatsappUrl;
  }

  // 6. Look for an internal contact/kontak page link if email wasn't found on homepage
  let contactPageHref: string | null = null;
  if (!bestEmail) {
    const contactLinkMatch = html.match(
      /href=["']([^"']*(?:contact|kontak|hubungi|about|tentang)[^"']*)["']/i
    );
    if (contactLinkMatch) {
      contactPageHref = contactLinkMatch[1];
    }
  }

  return { email: bestEmail, whatsappUrl, instagramUrl, phone, contactPageHref };
}

async function fetchPublicHtml(urlStr: string, timeoutMs: number): Promise<string | null> {
  let url: URL;
  try {
    url = new URL(urlStr);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (isPrivateOrDisallowedHost(url.hostname)) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url.toString(), {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'id-ID,id;q=0.9,en;q=0.7',
      },
    });
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('text/html') && !contentType.includes('application/xhtml')) {
      return null;
    }
    const text = await res.text();
    return text.slice(0, 350_000);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function extractPublicContactsFromWebsite(websiteUrl: string | null | undefined): Promise<{
  email: string | null;
  whatsappUrl: string | null;
  instagramUrl: string | null;
  phone: string | null;
}> {
  if (!websiteUrl) {
    return { email: null, whatsappUrl: null, instagramUrl: null, phone: null };
  }

  let parsed: URL;
  try {
    parsed = new URL(websiteUrl);
  } catch {
    return { email: null, whatsappUrl: null, instagramUrl: null, phone: null };
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');

  // Direct WhatsApp URL on Google Maps website field
  if (host === 'wa.me' || host === 'api.whatsapp.com') {
    const digitsMatch = websiteUrl.match(/(\d{9,15})/);
    const phoneInfo = digitsMatch ? formatIndonesianPhone(digitsMatch[1]) : { phone: null, whatsappUrl: websiteUrl };
    return {
      email: null,
      whatsappUrl: phoneInfo.whatsappUrl || websiteUrl,
      instagramUrl: null,
      phone: phoneInfo.phone,
    };
  }

  // Direct Instagram profile URL on Google Maps website field
  if (host === 'instagram.com') {
    return {
      email: null,
      whatsappUrl: null,
      instagramUrl: websiteUrl,
      phone: null,
    };
  }

  // Skip crawling huge third-party marketplace/social portals
  if (
    isPrivateOrDisallowedHost(host) ||
    NON_CRAWL_PORTAL_HOSTS.some((bad) => host === bad || host.endsWith(`.${bad}`))
  ) {
    return { email: null, whatsappUrl: null, instagramUrl: null, phone: null };
  }

  const homeHtml = await fetchPublicHtml(parsed.toString(), 7500);
  if (!homeHtml) {
    return { email: null, whatsappUrl: null, instagramUrl: null, phone: null };
  }

  const firstPass = extractContactsFromHtml(homeHtml);
  let email = firstPass.email;
  let whatsappUrl = firstPass.whatsappUrl;
  let instagramUrl = firstPass.instagramUrl;
  let phone = firstPass.phone;

  // If no email on homepage and there is a same-origin /contact or /kontak link, check it once
  if (!email && firstPass.contactPageHref) {
    try {
      const contactUrl = new URL(firstPass.contactPageHref, parsed.origin);
      if (contactUrl.origin === parsed.origin && contactUrl.pathname !== parsed.pathname) {
        const contactHtml = await fetchPublicHtml(contactUrl.toString(), 5000);
        if (contactHtml) {
          const secondPass = extractContactsFromHtml(contactHtml);
          email = email || secondPass.email;
          whatsappUrl = whatsappUrl || secondPass.whatsappUrl;
          instagramUrl = instagramUrl || secondPass.instagramUrl;
          phone = phone || secondPass.phone;
        }
      }
    } catch {
      // Ignore malformed relative href
    }
  }

  return { email, whatsappUrl, instagramUrl, phone };
}
