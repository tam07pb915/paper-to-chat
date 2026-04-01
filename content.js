// content.js — Extract article metadata from journal pages
// Supports: PubMed, Google Scholar, ScienceDirect, Wiley, Springer,
//           Taylor & Francis, SAGE, APA PsycNet, Oxford, Cambridge, JSTAGE, CiNii, etc.
// Most academic publishers embed Highwire Press meta tags (citation_*).

(() => {
  /**
   * Get content from a <meta> tag by name or property.
   */
  const meta = (name) => {
    const el =
      document.querySelector(`meta[name="${name}"]`) ||
      document.querySelector(`meta[property="${name}"]`) ||
      document.querySelector(`meta[name="${name}" i]`);
    return el ? el.getAttribute("content")?.trim() : null;
  };

  /**
   * Get content from ALL matching <meta> tags (e.g. multiple authors).
   */
  const metaAll = (name) =>
    [...document.querySelectorAll(`meta[name="${name}"], meta[name="${name}" i]`)]
      .map((el) => el.getAttribute("content")?.trim())
      .filter(Boolean);

  /**
   * Extract title with fallback chain.
   */
  const extractTitle = () =>
    meta("citation_title") ||
    meta("dc.title") ||
    meta("DC.Title") ||
    meta("og:title") ||
    document.querySelector("h1.article-title, h1.citationTitle, h1#title, .document-title h1, h1")?.textContent?.trim() ||
    document.title;

  /**
   * Extract authors.
   */
  const extractAuthors = () => {
    const authors =
      metaAll("citation_author").length > 0
        ? metaAll("citation_author")
        : metaAll("dc.creator").length > 0
          ? metaAll("dc.creator")
          : metaAll("DC.Creator");

    // Fallback: scrape visible author elements
    if (authors.length === 0) {
      document
        .querySelectorAll(
          '.author-name, .contrib-author, .authors__name, [data-testid="author-name"], .c-article-author-list__item'
        )
        .forEach((el) => {
          const name = el.textContent?.trim();
          if (name) authors.push(name);
        });
    }
    return authors;
  };

  /**
   * Extract abstract with fallback chain.
   */
  const extractAbstract = () => {
    // Meta tags first
    const abs =
      meta("citation_abstract") ||
      meta("dc.description") ||
      meta("DC.Description") ||
      meta("description") ||
      meta("og:description");
    if (abs) return abs;

    // DOM selectors for common journal layouts
    const selectors = [
      "#abstract .abstract-content",
      "#abstract p",
      "#Abs1-content p",
      ".abstract-content p",
      ".abstractSection p",
      'section[id="abstract"] p',
      '[data-testid="abstract"] p',
      ".hlFld-Abstract p",
      ".article-section__content p",
      ".abstract p",
    ];
    for (const sel of selectors) {
      const els = document.querySelectorAll(sel);
      if (els.length > 0) {
        return [...els].map((e) => e.textContent.trim()).join(" ");
      }
    }
    return null;
  };

  /**
   * Extract DOI.
   */
  const extractDOI = () => {
    const doi = meta("citation_doi") || meta("dc.identifier") || meta("DC.Identifier");
    if (doi) return doi.replace(/^doi:\s*/i, "");

    // Fallback: find DOI link in page
    const link = document.querySelector('a[href*="doi.org/"]');
    if (link) {
      const match = link.href.match(/doi\.org\/(.+)/);
      if (match) return decodeURIComponent(match[1]);
    }
    return null;
  };

  /**
   * Extract journal name.
   */
  const extractJournal = () =>
    meta("citation_journal_title") ||
    meta("citation_journal_abbrev") ||
    meta("dc.source") ||
    null;

  /**
   * Extract publication year.
   */
  const extractYear = () => {
    const date = meta("citation_publication_date") || meta("citation_date") || meta("dc.date");
    if (date) {
      const match = date.match(/(\d{4})/);
      if (match) return match[1];
    }
    return null;
  };

  /**
   * Extract full article text from the page (when accessible via proxy).
   * Returns null if only abstract/metadata is available.
   */
  const extractFullText = () => {
    // Common selectors for article body across major publishers
    const selectors = [
      // Elsevier / ScienceDirect
      "#body .section-paragraph",
      ".Body .section-paragraph",
      "#body p",
      // Wiley
      ".article-section__content p",
      ".article__body p",
      // Springer / Nature
      ".c-article-body p",
      ".c-article-section__content p",
      'article .main-content p',
      // Taylor & Francis
      ".hlFld-Fulltext p",
      ".NLM_sec p",
      // SAGE
      ".body p",
      ".hlFld-BodyText p",
      // Oxford Academic
      ".article-body p",
      // Cambridge University Press
      ".article-body-text p",
      ".body-content p",
      // APA PsycNet
      ".article-content p",
      // JSTAGE
      ".article-body p",
      "#article-body p",
      // Generic academic article
      'article[role="main"] p',
      "article .fulltext p",
      ".fulltext-content p",
      ".article-content p",
      "#article-content p",
    ];

    for (const sel of selectors) {
      const els = document.querySelectorAll(sel);
      if (els.length >= 3) {
        // At least 3 paragraphs suggests actual article content, not just abstract
        const text = [...els]
          .map((e) => e.textContent.trim())
          .filter((t) => t.length > 20) // skip very short fragments
          .join("\n\n");
        if (text.length > 500) {
          // Truncate to ~8000 chars to stay within Gemini token limits
          return text.length > 8000 ? text.slice(0, 8000) + "…" : text;
        }
      }
    }
    return null;
  };

  // Expose extraction function for the popup to call via messaging
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg.type === "EXTRACT_METADATA") {
      const data = {
        title: extractTitle(),
        authors: extractAuthors(),
        abstract: extractAbstract(),
        fulltext: extractFullText(),
        doi: extractDOI(),
        journal: extractJournal(),
        year: extractYear(),
        url: location.href,
      };
      sendResponse(data);
    }
    return true; // keep channel open for async
  });
})();
