/*
 * SKSSF Puthoor Unit - site builder
 * Reads content/ (blogs, gallery, campaigns) edited from the /admin panel
 * and writes the finished website into dist/.
 * Runs automatically on Netlify after every change (npm run build).
 */
const fs = require('fs');
const path = require('path');
const matter = require('gray-matter');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'site');
const OUT = path.join(ROOT, 'dist');
const CONTENT = path.join(ROOT, 'content');
const cfg = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'site.config.json'), 'utf8')); } catch (e) { return {}; } })();
const SITE_URL = (cfg.siteUrl || '').replace(/\/+$/, '');
const IST_END = 'T23:59:59+05:30';

/* ---------- helpers ---------- */
const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const rel = (p) => String(p || '').replace(/^\/+/, '');             // "/assets/x.jpg" -> "assets/x.jpg"
const isExternal = (u) => /^https?:\/\//i.test(u);
function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const a = path.join(from, e.name), b = path.join(to, e.name);
    e.isDirectory() ? copyDir(a, b) : fs.copyFileSync(a, b);
  }
}
function replaceRegion(html, name, content) {
  const re = new RegExp('<!--CMS:' + name + '-->[\\s\\S]*?<!--/CMS:' + name + '-->');
  if (!re.test(html)) throw new Error('Marker not found: ' + name);
  return html.replace(re, () => '<!--CMS:' + name + '-->\n' + content + '\n<!--/CMS:' + name + '-->');
}
const endISO = (d) => (d ? String(d).slice(0, 10) + IST_END : '');
function readJSON(f, fallback) { try { return JSON.parse(fs.readFileSync(path.join(CONTENT, f), 'utf8')); } catch (e) { console.warn('! could not read', f, e.message); return fallback; } }

/* ---------- tiny markdown renderer (matches the existing blog design) ---------- */
const unescapeMd = (t) => t.replace(/\\([\\`*_{}\[\]()#+\-.!|>~])/g, '$1');
function inline(t) {
  t = esc(unescapeMd(t.replace(/\\\s*$/, '')));
  t = t.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
       .replace(/(^|[\s(])_(.+?)_(?=[\s).,!?:;]|$)/g, '$1<em>$2</em>')
       .replace(/\*(.+?)\*/g, '<em>$1</em>')
       .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener" class="underline decoration-primary decoration-2 underline-offset-4">$1</a>');
  return t;
}
function isRtl(line) {
  const letters = (line.match(/\p{L}/gu) || []).length;
  if (!letters) return false;
  const rtl = (line.match(/[\u0590-\u08FF]/g) || []).length;
  return rtl / letters >= 0.6;
}
const ARABIC_P = 'dir="rtl" class="blog-arabic-line text-center font-semibold text-primary-deep py-2"';
const ARABIC_SPAN = 'dir="rtl" class="blog-arabic-line text-center font-semibold text-on-surface py-2 block"';
function renderMarkdown(md) {
  const blocks = String(md || '').replace(/\r\n/g, '\n').trim().split(/\n{2,}/);
  const out = [];
  for (let block of blocks) {
    block = block.replace(/\s+$/g, '');
    if (!block.trim()) continue;
    const lines = block.split('\n');
    const first = lines[0];
    let m;
    if ((m = first.match(/^(#{1,6})\s+(.*)$/)) && lines.length === 1) {
      out.push(m[1].length <= 2
        ? '<h2 class="font-headline text-headline-lg-mobile md:text-headline-lg text-primary-deep pt-gutter-md">' + inline(m[2]) + '</h2>'
        : '<h3 class="font-headline text-headline-md text-on-surface pt-gutter-sm">' + inline(m[2]) + '</h3>');
    } else if (/^(-{3,}|\*{3,})$/.test(first.trim()) && lines.length === 1) {
      out.push('<hr class="border-outline-variant">');
    } else if ((m = first.match(/^!\[([^\]]*)\]\(([^)\s]+)\)\s*$/)) && lines.length === 1) {
      out.push('<img loading="lazy" src="' + esc(isExternal(m[2]) ? m[2] : rel(m[2])) + '" alt="' + esc(m[1]) + '" class="w-full h-auto rounded-md border border-outline-variant">');
    } else if (/^\s*(\d+\.|[-*+])\s+/.test(first)) {
      const items = [];
      for (const ln of lines) {
        const im = ln.match(/^\s*(\d+\.|[-*+])\s+(.*)$/);
        if (im && !/^\s{3,}/.test(ln)) items.push({ bullet: !/\d/.test(im[1]), lines: [im[2]] });
        else if (items.length) items[items.length - 1].lines.push(ln.trim());
      }
      let n = 0;
      const lis = items.map((it) => {
        n++;
        const mark = it.bullet ? '• ' : n + '. ';
        if (it.lines.length === 1) return '<li>' + mark + inline(it.lines[0]) + '</li>';
        return '<li class="flex flex-col gap-gutter-sm">' + it.lines.map((l, i) =>
          isRtl(l) ? '<span ' + ARABIC_SPAN + '>' + inline(l) + '</span>' : '<span>' + (i === 0 ? mark : '') + inline(l) + '</span>').join('') + '</li>';
      });
      out.push('<div class="bg-primary/10 border border-primary/25 rounded-md p-5 sm:p-gutter-xl"><ol class="flex flex-col gap-gutter-md">' + lis.join('') + '</ol></div>');
    } else if (/^>\s?/.test(first)) {
      out.push('<blockquote class="border-l-4 border-primary pl-4 italic">' + lines.map((l) => inline(l.replace(/^>\s?/, ''))).join('<br>') + '</blockquote>');
    } else if (lines.length === 1 && isRtl(first)) {
      out.push('<p ' + ARABIC_P + '>' + inline(first) + '</p>');
    } else {
      out.push('<p>' + lines.map((l) => inline(l.trim())).join('<br>') + '</p>');
    }
  }
  return out.join('\n        ');
}
const plainText = (md) => String(md || '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/[#>*_`\[\]]/g, '').replace(/\(https?:[^)]*\)/g, '').replace(/\s+/g, ' ').trim();
function shorten(t, n) { if (t.length <= n) return t; const cut = t.slice(0, n); return cut.slice(0, Math.max(cut.lastIndexOf(' '), n * 0.6)).trim() + '…'; }

/* ---------- load content ---------- */
function loadBlogs() {
  const dir = path.join(CONTENT, 'blogs');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => {
    const { data, content } = matter(fs.readFileSync(path.join(dir, f), 'utf8'));
    const slug = f.replace(/\.md$/, '');
    const summary = (data.summary && String(data.summary).trim()) || shorten(plainText(content.split(/\n{2,}/).slice(0, 2).join(' ')), 150);
    const time = (data.date instanceof Date ? data.date.getTime() : new Date(String(data.date || '').replace(' ', 'T')).getTime()) || 0;
    return { slug, file: 'blog-' + slug + '.html', title: String(data.title || slug), author: String(data.author || ''), time, summary, body: content };
  }).sort((a, b) => b.time - a.time);
}

/* ---------- generators ---------- */
const READ_MORE_HOME = 'shrink-0 inline-flex items-center justify-center px-3.5 py-1.5 rounded-full bg-primary text-on-primary font-label text-xs transition-colors hover:bg-primary-deep';
function homeBlogCard(b, i) {
  const cls = i === 0 ? 'bg-primary/10 border border-primary/25' : 'bg-surface-alt border border-outline-variant';
  const tcls = i === 0 ? 'text-lg' : 'text-base';
  return `<article class="${cls} rounded-xl shadow-sm p-4 flex flex-col gap-2.5">
        <div class="flex items-start justify-between gap-2">
          <div>
            <h3 class="font-display ${tcls} font-bold text-on-surface leading-snug">${esc(b.title)}</h3>
            <p class="font-display text-xs text-on-surface-variant mt-0.5">${esc(b.author)}</p>
          </div>
          <a href="${esc(b.file)}" class="${READ_MORE_HOME}">Read more →</a>
        </div>
        <p class="font-display text-sm text-on-surface-variant leading-relaxed">${esc(b.summary)}</p>
      </article>`;
}
function listBlogCard(b, i) {
  return `<article class="h-full bg-surface-alt border border-outline-variant rounded-md p-6 sm:p-gutter-xl flex flex-col justify-between gap-gutter-md hover:border-primary transition-colors">
        <div class="flex flex-col gap-gutter-sm">
          <h2 class="font-display ${i === 0 ? 'text-headline-md' : 'text-title-lg'} text-on-surface">${esc(b.title)}</h2>
          <p class="font-display text-label-lg text-on-surface-variant">${esc(b.author)}</p>
          <p class="font-display text-body-lg text-on-surface-variant leading-relaxed">${esc(b.summary)}</p>
        </div>
        <div class="pt-gutter-xs">
          <a href="${esc(b.file)}" class="font-label text-label-lg text-on-surface underline decoration-primary decoration-2 underline-offset-4 hover:text-primary-deep">Read more →</a>
        </div>
      </article>`;
}
function slide(c) {
  const ends = c.end_date ? ` data-ends="${endISO(c.end_date)}" data-after="remove"` : '';
  const link = (c.link || '').trim();
  const ext = isExternal(link) ? ' target="_blank" rel="noopener"' : '';
  const a = link ? `
        <a href="${esc(link)}"${ext} class="absolute bottom-[14px] left-1/2 -translate-x-1/2 whitespace-nowrap font-label text-[14px] font-semibold text-white hover:underline decoration-1 underline-offset-4 drop-shadow-sm">Know More →</a>` : '';
  return `<article${ends} class="campaign-slide shrink-0 w-full snap-start snap-always">
        <h3 class="sr-only">${esc(c.title)}</h3>
        <div class="relative aspect-[16/9] w-full rounded-xl overflow-hidden shadow-lg border border-navy-muted/20 bg-navy">
          <img loading="lazy" src="${esc(rel(c.poster))}" alt="${esc(c.title)}" class="w-full h-full object-cover block">
          <div class="pointer-events-none absolute inset-x-0 bottom-0 h-[40px] bg-gradient-to-t from-black/55 to-transparent" aria-hidden="true"></div>${a}
        </div>
      </article>`;
}
function dots(n) {
  return Array.from({ length: n }, (_, i) =>
    `<button type="button" aria-label="Go to slide ${i + 1}" class="w-2.5 h-2.5 rounded-full ${i === 0 ? 'bg-primary' : 'bg-navy-muted/40'} transition-colors"></button>`).join('\n        ');
}
function homeGalleryItem(p, i) {
  return `<div class="aspect-[4/5] rounded-md overflow-hidden border border-outline-variant bg-surface">
          <img loading="lazy" src="${esc(rel(p.image))}" alt="${esc(p.caption || 'Gallery photo ' + (i + 1))}" class="w-full h-full object-cover block">
        </div>`;
}
function galleryItem(p, i) {
  return `<button type="button" class="gallery-item group block w-full mb-4 break-inside-avoid rounded-xl overflow-hidden shadow-md hover:shadow-xl border border-outline-variant bg-surface-alt transition-shadow duration-state-change focus:outline-none focus:ring-2 focus:ring-primary" aria-label="Open gallery image ${i + 1}">
          <img loading="lazy" src="${esc(rel(p.image))}" alt="${esc(p.caption || 'Gallery photo ' + (i + 1))}" class="w-full h-auto block transition-transform duration-300 group-hover:scale-105">
        </button>`;
}
function extraCampaign(c) {
  const ends = c.end_date ? ` data-ends="${endISO(c.end_date)}"` : '';
  const move = c.end_date ? `${ends} data-after="move:panel-completed"` : '';
  const badge = c.end_date ? `<span${ends} data-after="badge" ` : '<span ';
  const link = (c.link || '').trim();
  const ext = isExternal(link) ? ' target="_blank" rel="noopener noreferrer"' : '';
  let when = '';
  if (c.end_date) {
    const d = new Date(String(c.end_date).slice(0, 10) + 'T00:00:00+05:30');
    when = `<span class="px-3 py-1 rounded-full bg-surface border border-outline-variant font-label text-label-md text-on-surface-variant">Last date: ${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' })}</span>`;
  }
  const btn = link ? `
          <div class="flex flex-wrap items-center gap-gutter-sm pt-gutter-sm border-t border-outline-variant">
            <a href="${esc(link)}"${ext} class="inline-flex items-center justify-center gap-gutter-xs px-gutter-lg py-3 rounded-full bg-primary text-on-primary font-label text-label-lg transition-colors duration-state-change hover:bg-primary-deep"><span>Know More</span><span class="material-symbols-outlined text-title-md" aria-hidden="true">arrow_forward</span></a>
          </div>` : '';
  return `<article${move} class="h-full bg-surface-alt border border-outline-variant rounded-md overflow-hidden flex flex-col justify-between shadow-sm">
        <div class="w-full aspect-video overflow-hidden border-b border-outline-variant bg-surface">
          <img loading="lazy" src="${esc(rel(c.poster))}" alt="${esc(c.title)}" class="w-full h-full object-cover object-center block">
        </div>
        <div class="p-gutter-lg flex-1 flex flex-col justify-between gap-gutter-lg">
          <div class="flex flex-col gap-gutter-md">
            <div class="flex flex-wrap items-center gap-gutter-sm">${badge}class="px-3 py-1 rounded-full bg-cta text-on-cta font-label text-label-md uppercase tracking-wider">Ongoing</span>${when}</div>
            <h2 class="font-display text-headline-lg-mobile md:text-headline-lg text-on-surface">${esc(c.title)}</h2>
          </div>${btn}
        </div>
      </article>`;
}

/* ---------- build ---------- */
async function main() {
  fs.rmSync(OUT, { recursive: true, force: true });
  copyDir(SRC, OUT);
  fs.rmSync(path.join(OUT, '_templates'), { recursive: true, force: true });

  const blogs = loadBlogs();
  const gallery = (readJSON('gallery.json', { photos: [] }).photos || []).filter((p) => p && p.image);
  const campaigns = (readJSON('campaigns.json', { campaigns: [] }).campaigns || []).filter((c) => c && c.poster && c.title);
  const read = (f) => fs.readFileSync(path.join(OUT, f), 'utf8');
  const write = (f, s) => fs.writeFileSync(path.join(OUT, f), s);

  // HOME
  let h = read('index.html');
  h = replaceRegion(h, 'HOME_SLIDES', campaigns.map(slide).join('\n      '));
  h = replaceRegion(h, 'HOME_DOTS', dots(campaigns.length));
  h = replaceRegion(h, 'HOME_BLOGS', blogs.slice(0, 3).map(homeBlogCard).join('\n      '));
  h = replaceRegion(h, 'HOME_GALLERY', gallery.slice(0, 4).map(homeGalleryItem).join('\n        '));
  write('index.html', h);

  // BLOGS LIST
  write('blogs.html', replaceRegion(read('blogs.html'), 'BLOGS_LIST', blogs.map(listBlogCard).join('\n      ')));

  // GALLERY
  write('gallery.html', replaceRegion(read('gallery.html'), 'GALLERY_GRID', gallery.map(galleryItem).join('\n        ')));

  // CAMPAIGNS (extra posters added from the admin)
  const extras = campaigns.filter((c) => !(c.builtin === true || c.builtin === 'true'));
  write('campaigns.html', replaceRegion(read('campaigns.html'), 'CAMPAIGN_EXTRAS',
    extras.length ? '<div class="grid grid-cols-1 lg:grid-cols-2 gap-gutter-xl items-stretch">\n      ' + extras.map(extraCampaign).join('\n      ') + '\n    </div>' : ''));

  // BLOG PAGES
  const tpl = fs.readFileSync(path.join(SRC, '_templates', 'blog.html'), 'utf8');
  for (const b of blogs) {
    let p = tpl.replace(/\{\{title_enc\}\}/g, encodeURIComponent(b.title)).replace(/\{\{title\}\}/g, esc(b.title)).replace(/\{\{author\}\}/g, esc(b.author));
    const og = '\n  <meta name="description" content="' + esc(b.summary) + '">\n  <meta property="og:type" content="article">\n  <meta property="og:title" content="' + esc(b.title) + '">\n  <meta property="og:description" content="' + esc(b.summary) + '">' +
      (SITE_URL ? '\n  <meta property="og:url" content="' + SITE_URL + '/' + b.file + '">\n  <meta property="og:image" content="' + SITE_URL + '/assets/img/hero-crowd.jpg">' : '');
    p = p.replace(/<\/title>/, '</title>' + og);
    write(b.file, replaceRegion(p, 'BLOG_BODY', renderMarkdown(b.body)));
  }

  // IMAGE OPTIMISATION for uploads from the admin (resize big phone photos)
  try {
    const sharp = require('sharp');
    const up = path.join(OUT, 'assets', 'uploads');
    if (fs.existsSync(up)) {
      for (const f of fs.readdirSync(up)) {
        const fp = path.join(up, f), ext = path.extname(f).toLowerCase();
        if (!['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) continue;
        const before = fs.statSync(fp).size;
        let img = sharp(fp).rotate().resize({ width: 1800, withoutEnlargement: true });
        img = ext === '.png' ? img.png({ compressionLevel: 9 }) : ext === '.webp' ? img.webp({ quality: 82 }) : img.jpeg({ quality: 82, mozjpeg: true });
        const buf = await img.toBuffer();
        if (buf.length < before) fs.writeFileSync(fp, buf);
      }
    }
  } catch (e) { console.warn('! image optimisation skipped:', e.message); }

  fs.writeFileSync(path.join(OUT, 'robots.txt'), 'User-agent: *\nDisallow: /admin/\n');
  console.log('Built: %d blogs, %d gallery photos, %d campaigns -> dist/', blogs.length, gallery.length, campaigns.length);
}
main().catch((e) => { console.error(e); process.exit(1); });
