module.exports = function (eleventyConfig) {
  // Poze mai mici pe telefon: fiecare <img> din /assets/img primeste srcset cu variantele WebP facute de tools/webp.py,
  // iar fundalurile din style="background-image:url(...)" trec pe WebP (mic pe telefon, mare pe ecran lat).
  const imgSizes = (() => { try { return require("./src/_data/imgsizes.json"); } catch { return {}; } })();
  const webp = (url, w, sizes) => url.replace(/\.(jpe?g|png)$/i, w === sizes[sizes.length - 1] ? ".webp" : `-${w}.webp`);
  eleventyConfig.addTransform("responsive-images", function (html) {
    if (!(this.page.outputPath || "").endsWith(".html")) return html;
    html = html.replace(/<img\b([^>]*?)\bsrc="(\/assets\/img\/[^"?]+\.(?:jpe?g|png))"([^>]*)>/gi, (m, pre, url, post) => {
      const sizes = imgSizes[url];
      if (!sizes || /\bsrcset=/.test(pre + post)) return m;
      const set = sizes.map((w) => `${webp(url, w, sizes)} ${w}w`).join(", ");
      const sz = /\bsizes=/.test(pre + post) ? "" : ` sizes="(max-width: 760px) 100vw, 50vw"`;
      const dec = /\bdecoding=/.test(pre + post) ? "" : ` decoding="async"`;
      return `<img${pre}src="${url}" srcset="${set}"${sz}${dec}${post}>`;
    });
    html = html.replace(/style="([^"]*?)background-image:\s*url\(['"]?(\/assets\/img\/[^'")?]+\.(?:jpe?g|png))['"]?\)\s*;?([^"]*)"/gi, (m, pre, url, post) => {
      const sizes = imgSizes[url];
      if (!sizes) return m;
      const small = webp(url, sizes.find((w) => w >= 800) || sizes[sizes.length - 1], sizes);
      const big = webp(url, sizes[sizes.length - 1], sizes);
      return `style="${pre}--bg-sm:url('${small}');--bg:url('${big}');${post}" data-bg`;
    });
    // galeria de pe pagina apartamentului e facuta din JS: ii dam marimile WebP pentru pozele ei
    html = html.replace(/data-photos="([^"]+)"/g, (m, enc) => {
      let list = [];
      try { list = JSON.parse(decodeURIComponent(enc)).photos || []; } catch { return m; }
      const map = {};
      for (const u of list) if (imgSizes[u]) map[u] = imgSizes[u];
      return Object.keys(map).length ? `${m} data-img-sizes="${encodeURIComponent(JSON.stringify(map))}"` : m;
    });
    return html;
  });
  // Copiaza fisierele statice (imagini, css, admin) direct in output
  eleventyConfig.addPassthroughCopy({ "src/assets": "assets" });
  eleventyConfig.addPassthroughCopy({ "src/well-known": ".well-known" });
  eleventyConfig.addPassthroughCopy({ "src/static": "." });

  // Colectii de apartamente, separate pe limba, ordonate dupa campul "order"
  const byOrder = (a, b) => (a.data.order || 99) - (b.data.order || 99);
  eleventyConfig.addCollection("apartmentsRo", (api) =>
    api.getFilteredByGlob("src/apartments/*.md").filter((i) => i.data.lang === "ro").sort(byOrder)
  );
  eleventyConfig.addCollection("apartmentsEn", (api) =>
    api.getFilteredByGlob("src/apartments/*.md").filter((i) => i.data.lang === "en").sort(byOrder)
  );

  return {
    dir: {
      input: "src",
      output: "_site",
      includes: "_includes",
      data: "_data"
    },
    markdownTemplateEngine: "njk",
    htmlTemplateEngine: "njk"
  };
};
