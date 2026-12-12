"use strict";
(() => {
  const A = window.AO;
  // Creator attribution is product content, independent of each office's branding.
  // These public details and both biographies were supplied by the creator.
  const creator = Object.freeze({
    name: Object.freeze({fa: "محسن کرمی", en: "Mohsen Karami"}),
    title: Object.freeze({fa: "متخصص فناوری اطلاعات و توسعه‌دهنده هوش مصنوعی", en: "IT Specialist & AI Developer"}),
    qualification: Object.freeze({
      fa: "متخصص فناوری اطلاعات، دارای مدرک تخصصی FISI (Fachinformatiker für Systemintegration) از آلمان.",
      en: "IT specialist based in Germany, qualified as a Fachinformatiker für Systemintegration (FISI)."
    }),
    biography: Object.freeze({
      fa: "با علاقه به فناوری، هوش مصنوعی و Vibe Coding، به طراحی و توسعه نرم‌افزارهای کاربردی می‌پردازم. هدف من تبدیل ایده‌ها به ابزارهای دیجیتال ساده، هوشمند و مفید برای آسان‌تر کردن زندگی روزمره است.",
      en: "Passionate about technology, artificial intelligence, and Vibe Coding, I develop practical software and applications powered by AI. My goal is to transform ideas into simple, intelligent, and useful digital tools that make everyday life easier."
    }),
    support: Object.freeze({
      fa: "این برنامه با علاقه و انگیزه توسعه داده شده است. اگر از آن رضایت دارید، می‌توانید با خرید یک قهوه مجازی از من و ادامه توسعه پروژه‌هایم حمایت کنید.",
      en: "This application was developed with passion and dedication. If you find it useful, consider buying me a virtual coffee to support my work and future projects."
    }),
    voluntary: Object.freeze({fa: "حمایت شما کاملاً داوطلبانه است.", en: "Your support is entirely voluntary and greatly appreciated."}),
    motto: Object.freeze({fa: "با قدرت هوش مصنوعی، با خلاقیت انسانی، برای زندگی روزمره.", en: "Powered by AI. Inspired by human creativity. Built for everyday life."}),
    email: "info@mohsenkarami.de",
    website: "https://www.mohsenkarami.de",
    github: "https://github.com/mohsenk2159",
    coffee: "https://buymeacoffee.com/mohsenkarami"
  });
  const l = (fa, en) => A.l(fa, en), e = value => A.esc(value);
  const localized = value => value[A.state.lang] || value.fa || value.en || "";
  const icons = {
    website: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a18 18 0 0 1 0 18 18 18 0 0 1 0-18Z"/>',
    github: '<path d="M9 19c-4.5 1.5-4.5-2.5-6-3m12 6v-3.9a3.4 3.4 0 0 0-.9-2.6c3-.3 6.2-1.5 6.2-6.9a5.4 5.4 0 0 0-1.5-3.7 5 5 0 0 0-.1-3.7s-1.2-.4-3.9 1.4a13.4 13.4 0 0 0-7 0C5.1.8 3.9 1.2 3.9 1.2a5 5 0 0 0-.1 3.7 5.4 5.4 0 0 0-1.5 3.7c0 5.4 3.2 6.6 6.2 6.9a3.4 3.4 0 0 0-.9 2.6V22"/>',
    email: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 6 9 7 9-7"/>',
    coffee: '<path d="M5 8h12v8a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4V8Zm12 1h2a3 3 0 1 1 0 6h-2M4 23h15M8 2v3m4-3v3m4-3v3"/>'
  };
  const icon = name => `<svg class="about-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${icons[name]}</svg>`;
  function secureUrl(value) {
    try {
      const url = new URL(value);
      return url.protocol === "https:" && !url.username && !url.password ? url : null;
    } catch { return null; }
  }
  function contactLinks() {
    const links = [];
    for (const [kind, label, value] of [
      ["website", l("وب‌سایت", "Website"), creator.website],
      ["github", l("گیت‌هاب", "GitHub"), creator.github],
      ["email", l("ایمیل", "Contact Me"), creator.email]
    ]) {
      const url = kind === "email" ? null : secureUrl(value);
      if (kind === "email" && !/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(value)) continue;
      if (kind !== "email" && !url) continue;
      const href = kind === "email" ? "mailto:" + value : url.href;
      const address = kind === "email" ? value : url.hostname + (url.pathname === "/" ? "" : url.pathname);
      links.push(`<a class="about-contact" href="${e(href)}"${kind === "email" ? "" : ' target="_blank" rel="noopener noreferrer"'}><span class="about-contact-label">${icon(kind)}<span>${e(label)}</span></span><bdi class="about-contact-address" dir="ltr">${e(address)}</bdi></a>`);
    }
    return `<div class="about-contacts">${links.join("")}</div>`;
  }
  A.views.about = () => {
    const name = A.state.lang === "fa"
      ? `<bdi dir="rtl">${e(creator.name.fa)}</bdi><span class="about-name-divider" aria-hidden="true">|</span><bdi dir="ltr" lang="en">${e(creator.name.en)}</bdi>`
      : e(creator.name.en);
    const coffeeUrl = secureUrl(creator.coffee);
    const qualification = A.state.lang === "fa"
      ? e(creator.qualification.fa).replace("FISI (Fachinformatiker für Systemintegration)", '<bdi dir="ltr" lang="de">FISI (Fachinformatiker für Systemintegration)</bdi>')
      : e(creator.qualification.en);
    return A.heading(l("درباره توسعه‌دهنده", "About the Developer"), l("آشنایی با سازنده برنامه و راه‌های ارتباطی", "Meet the developer and connect")) +
      `<section class="about-screen" aria-label="${e(l("معرفی توسعه‌دهنده", "Developer introduction"))}"><article class="panel about-profile-card">
        <header class="about-profile-header">
          <img class="about-developer-logo" src="/assets/creator-logo.png" width="160" height="160" alt="${e(l("لوگوی محسن کرمی", "Mohsen Karami logo"))}" decoding="async">
          <h2 class="about-creator-name">${name}</h2>
          <p class="about-creator-title">${e(localized(creator.title))}</p>
          <p class="about-location">${e(l("آلمان", "Germany"))}<span aria-hidden="true"> · </span><bdi dir="ltr" lang="de">FISI</bdi></p>
          <ul class="about-tags" aria-label="${e(l("علاقه‌مندی‌ها", "Interests"))}"><li class="about-tag-ai">${e(l("هوش مصنوعی", "AI"))}</li><li class="about-tag-vibe" dir="ltr" lang="en">Vibe Coding</li><li class="about-tag-software">${e(l("توسعه نرم‌افزار", "Software Development"))}</li></ul>
        </header>
        <div class="about-biography"><p class="about-qualification">${qualification}</p><p>${e(localized(creator.biography))}</p></div>
        <p class="about-motto"><strong>${e(localized(creator.motto))}</strong></p>
        <section class="about-connect" aria-labelledby="aboutConnectTitle"><h3 id="aboutConnectTitle">${e(l("راه‌های ارتباطی", "Connect with Me"))}</h3>${contactLinks()}</section>
        <section class="about-support" aria-labelledby="aboutSupportTitle"><h3 id="aboutSupportTitle">${icon("coffee")}${e(l("حمایت از توسعه‌دهنده", "Support the Developer"))}</h3><p>${e(localized(creator.support))}</p>
          ${coffeeUrl ? `<a class="about-coffee" href="${e(coffeeUrl.href)}" target="_blank" rel="noopener noreferrer">${icon("coffee")}<span>${e(l("یک قهوه مهمان من کنید", "Buy me a coffee"))}</span></a><bdi class="about-support-address" dir="ltr">${e(coffeeUrl.hostname + coffeeUrl.pathname)}</bdi>` : ""}
          <p class="about-voluntary">${e(localized(creator.voluntary))}</p>
        </section>
        <footer class="about-profile-footer"><p>${e(l("ساخته‌شده با", "Made with"))} <span class="about-heart" aria-label="${e(l("عشق", "love"))}">♥</span> ${e(l("در آلمان", "in Germany"))}</p><p class="about-copyright"><bdi dir="ltr">© ${e(l("۲۰۲۶", "2026"))} Mohsen Karami</bdi></p></footer>
      </article></section>`;
  };
})();
