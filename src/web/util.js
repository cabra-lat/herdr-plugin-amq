export function escapeHtml(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export function formatMetricDuration(ms) {
  if (ms === null || ms === undefined) return "—";
  const seconds = Math.max(0, Math.round(Number(ms) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${seconds % 60}s`;
}

export function renderMarkdown(md) {
    if (!md) return "";

    // 1. Normalize line endings to LF
    const text = String(md).replace(/\r\n/g, "\n").replace(/\r/g, "\n");

    // 2. Extract fenced code blocks line-by-line so comments (# ...) are never treated as headings
    const lines = text.split("\n");
    let inCodeBlock = false;
    let codeFence = "";
    let codeLang = "";
    let codeLines = [];
    const proseLines = [];
    const codeBlocks = [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!inCodeBlock) {
        const fenceMatch = line.match(/^[ \t]*(`{3,}|~{3,})([a-zA-Z0-9_+#.-]*)[^\n]*$/);
        if (fenceMatch) {
          inCodeBlock = true;
          codeFence = fenceMatch[1];
          codeLang = (fenceMatch[2] || "code").trim();
          codeLines = [];
          continue;
        }
        proseLines.push(line);
      } else {
        const closeMatch = line.match(/^[ \t]*(`{3,}|~{3,})[ \t]*$/);
        if (closeMatch && closeMatch[1][0] === codeFence[0] && closeMatch[1].length >= codeFence.length) {
          inCodeBlock = false;
          const cleanCode = codeLines.join("\n");
          const escapedCode = escapeHtml(cleanCode);
          const blockHtml = `<div class="code-block-wrapper">
  <div class="code-block-header">
    <span class="code-lang">${escapeHtml(codeLang || "code")}</span>
    <button class="copy-code-btn" onclick="copyCode(this)">Copy</button>
  </div>
  <pre><code>${escapedCode}</code></pre>
</div>`;
          const idx = codeBlocks.length;
          codeBlocks.push(blockHtml);
          proseLines.push(`\x00AMQ_BLOCK_${idx}_\x00`);
          continue;
        }
        codeLines.push(line);
      }
    }

    // Handle unclosed fenced code block at end of input
    if (inCodeBlock) {
      const cleanCode = codeLines.join("\n");
      const escapedCode = escapeHtml(cleanCode);
      const blockHtml = `<div class="code-block-wrapper">
  <div class="code-block-header">
    <span class="code-lang">${escapeHtml(codeLang || "code")}</span>
    <button class="copy-code-btn" onclick="copyCode(this)">Copy</button>
  </div>
  <pre><code>${escapedCode}</code></pre>
</div>`;
      const idx = codeBlocks.length;
      codeBlocks.push(blockHtml);
      proseLines.push(`\x00AMQ_BLOCK_${idx}_\x00`);
    }

    let prose = proseLines.join("\n");

    // 3. Extract inline code so inline snippets are not affected by prose formatting
    const inlineCodes = [];
    prose = prose.replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, (match, fence, code) => {
      const escaped = escapeHtml(code);
      const idx = inlineCodes.length;
      inlineCodes.push(`<code class="inline-code">${escaped}</code>`);
      return `\x00AMQ_INLINE_${idx}_\x00`;
    });

    // 4. Escape remaining HTML in prose for injection protection
    let html = escapeHtml(prose);

    // 5. Blockquotes (handling both escaped &gt; and unescaped >)
    html = html.replace(/^(?:&gt;|>)[ \t]?(.*$)/gm, '<blockquote class="md-quote">$1</blockquote>');
    html = html.replace(/<\/blockquote>\n<blockquote class="md-quote">/g, "<br>");

    // 6. Headings in prose (requiring whitespace after # to avoid false matches on tags or includes)
    html = html.replace(/^######[ \t]+(.*$)/gm, '<h6 class="md-h6">$1</h6>');
    html = html.replace(/^#####[ \t]+(.*$)/gm, '<h5 class="md-h5">$1</h5>');
    html = html.replace(/^####[ \t]+(.*$)/gm, '<h4 class="md-h4">$1</h4>');
    html = html.replace(/^###[ \t]+(.*$)/gm, '<h3 class="md-h3">$1</h3>');
    html = html.replace(/^##[ \t]+(.*$)/gm, '<h2 class="md-h2">$1</h2>');
    html = html.replace(/^#[ \t]+(.*$)/gm, '<h1 class="md-h1">$1</h1>');

    // 7. Markdown tables in prose
    const tableRegex = /((?:^[ \t]*\|?[^\n\r|]+(?:\|[^\n\r|]+)+\|?[ \t]*\n)(?:^[ \t]*\|?(?:[ \t]*:?-+:?[ \t]*\|)+(?:[ \t]*:?-+:?[ \t]*)\|?[ \t]*\n)(?:^[ \t]*\|?[^\n\r|]+(?:\|[^\n\r|]+)+\|?[ \t]*(?:\n|$))+)/gm;
    html = html.replace(tableRegex, (match) => {
      const tableLines = match.trim().split(/\n/).map((l) => l.trim()).filter(Boolean);
      if (tableLines.length < 2) return match;
      const parseRow = (line) => {
        let clean = line;
        if (clean.startsWith("|")) clean = clean.slice(1);
        if (clean.endsWith("|")) clean = clean.slice(0, -1);
        return clean.split("|").map((c) => c.trim());
      };
      const headerCols = parseRow(tableLines[0]);
      const alignLine = parseRow(tableLines[1]);
      const aligns = alignLine.map((col) => {
        const left = col.startsWith(":");
        const right = col.endsWith(":");
        if (left && right) return "center";
        if (right) return "right";
        return "left";
      });
      let tableHtml = '<div class="table-container"><table class="md-table"><thead><tr>';
      headerCols.forEach((col, idx) => {
        const align = aligns[idx] || "left";
        tableHtml += `<th style="text-align: ${align}">${col}</th>`;
      });
      tableHtml += "</tr></thead><tbody>";
      for (let j = 2; j < tableLines.length; j++) {
        const rowCols = parseRow(tableLines[j]);
        tableHtml += "<tr>";
        headerCols.forEach((_, idx) => {
          const cell = rowCols[idx] !== undefined ? rowCols[idx] : "";
          const align = aligns[idx] || "left";
          tableHtml += `<td style="text-align: ${align}">${cell}</td>`;
        });
        tableHtml += "</tr>";
      }
      tableHtml += "</tbody></table></div>\n";
      return tableHtml;
    });

    // 8. Bold, Italic, Strikethrough in prose
    html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    html = html.replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, "$1<em>$2</em>");
    html = html.replace(/~~([^~]+)~~/g, "<del>$1</del>");

    // 9. Lists in prose
    html = html.replace(/^([0-9]+\.|\([0-9]+\))[ \t]+(.*$)/gm, '<div class="md-list-item"><span class="md-list-num">$1</span> <span>$2</span></div>');
    html = html.replace(/^[-*+][ \t]+(.*$)/gm, '<div class="md-bullet-item">• $1</div>');

    // 10. Links in prose: [text](url). Protect existing anchors while
    // linkifying bare URLs so a URL used as link text is never nested.
    const markdownLinks = [];
    html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (match, label, url) => {
      const token = `\x00AMQ_MD_LINK_${markdownLinks.length}\x00`;
      markdownLinks.push(`<a href="${url}" target="_blank" rel="noopener" class="md-link">${label}</a>`);
      return token;
    });
    html = html.replace(/(?<![\p{L}\p{N}_"'=])((?:https?:\/\/)[^\s<]+)/giu, (match, rawUrl) => {
      let url = rawUrl;
      let suffix = "";
      while (/[.,!?;:)}\]]$/.test(url)) {
        suffix = url.slice(-1) + suffix;
        url = url.slice(0, -1);
      }
      if (!url) return match;
      return `<a href="${url}" target="_blank" rel="noopener" class="md-link">${url}</a>${suffix}`;
    });
    for (let linkIndex = 0; linkIndex < markdownLinks.length; linkIndex++) {
      html = html.replace(`\x00AMQ_MD_LINK_${linkIndex}\x00`, () => markdownLinks[linkIndex]);
    }

    // 11. Paragraph breaks in prose
    html = html.replace(/\n{2,}/g, '<div class="md-para-break"></div>');

    // 12. Restore inline code
    for (let k = 0; k < inlineCodes.length; k++) {
      html = html.replace(`\x00AMQ_INLINE_${k}_\x00`, () => inlineCodes[k]);
    }

    // 13. Restore code blocks
    for (let b = 0; b < codeBlocks.length; b++) {
      html = html.replace(`\x00AMQ_BLOCK_${b}_\x00`, () => codeBlocks[b]);
    }

    return html;
  }

  // ─── Attachments Section ───────────────────────────────────────────────────

  // ─── The source, next to the rendering ──────────────────────────────────────
  //
  // A rendered message and the markdown the sender wrote are two different things, and a
  // reader who cannot see the source cannot tell which one they are looking at. That is not
  // hypothetical: a 42-byte probe attachment was read as a broken deliverable because nothing
  // on this surface let the reader open the file and see it was deliberate.
  //
  // Two actions, both one click from the message, because the reader's goal is to see what
  // was actually sent:
  //   see raw  -> opens the text/plain bytes in a NEW tab. New, not current: replacing the
  //               reading view with the source loses the place the reader was.
  //   copy     -> the same bytes on the clipboard, from the JSON envelope rather than by
  //               scraping the tab, so a copied source is not a second lossy rendering.


export function formatTimestamp(isoStr) {
  if (!isoStr) return "";
  const d = new Date(isoStr);
  const now = new Date();
  const isToday = d.toDateString() === now.toDateString();
  if (isToday) return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}

export function levenshtein(a, b) {
    if (a.length === 0) return b.length;
    if (b.length === 0) return a.length;
    const matrix = [];
    for (let i = 0; i <= b.length; i++) matrix[i] = [i];
    for (let j = 0; j <= a.length; j++) matrix[0][j] = j;
    for (let i = 1; i <= b.length; i++) {
      for (let j = 1; j <= a.length; j++) {
        if (b.charAt(i - 1) === a.charAt(j - 1)) {
          matrix[i][j] = matrix[i - 1][j - 1];
        } else {
          matrix[i][j] = Math.min(
            matrix[i - 1][j - 1] + 1,
            Math.min(matrix[i][j - 1] + 1, matrix[i - 1][j] + 1)
          );
        }
      }
    }
    return matrix[b.length][a.length];
  }

export function highlightTerms(htmlText, query) {
    if (!htmlText || !query) return htmlText;

    const rawTokens = (query.match(/(?:[^\s"]+|"[^"]*")+/g) || []);
    const tokens = [];

    for (const raw of rawTokens) {
      const clean = raw.replace(/^"|"$/g, "").trim();
      if (!clean) continue;
      if (clean.includes(":")) {
        const idx = clean.indexOf(":");
        const prefix = clean.slice(0, idx).toLowerCase();
        const val = clean.slice(idx + 1).replace(/^"|"$/g, "").trim();
        if ((prefix === "from" || prefix === "to" || prefix === "recipient") && val && val.toLowerCase() !== "me") {
          tokens.push(val);
        }
      } else if (clean.length >= 1) {
        tokens.push(clean);
      }
    }

    if (!tokens.length) return htmlText;

    let result = htmlText;
    for (const term of tokens) {
      const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(`(?![^<]*>)(${escaped})`, "gi");
      if (regex.test(result)) {
        result = result.replace(regex, '<mark class="search-highlight">$1</mark>');
      } else if (term.length >= 4) {
        // Fuzzy word match highlighting for typo queries (e.g. filtwr -> filter)
        const t = term.toLowerCase();
        result = result.replace(/(?![^<]*>)\b([a-zA-Z0-9_-]+)\b/g, (match, word) => {
          const w = word.toLowerCase();
          if (Math.abs(w.length - t.length) <= 2 && levenshtein(w, t) <= (t.length <= 5 ? 1 : 2)) {
            return `<mark class="search-highlight">${word}</mark>`;
          }
          return match;
        });
      }
    }
    return result;
  }




export function formatHistoryWindow(history, t, fmtDuration) {
  const samples = history?.samples?.length ?? 0;
  const retention = history?.retention || {};
  if (retention.mode !== "window" || !retention.droppedOld) return String(samples);
  const dur = typeof fmtDuration === 'function' ? fmtDuration(retention.windowMs) : String(retention.windowMs || '');
  if (typeof t === "function") {
    return t("metrics.historyWindowed").replace("{shown}", String(samples)).replace("{total}", String(retention.total ?? samples)).replace("{window}", dur);
  }
  return `${samples}/${retention.total ?? samples} (${dur})`;
}

export function showToast(msg) {
  const toast = document.createElement("div");
  toast.className = "agmail-toast";
  toast.textContent = msg;
  toast.style.cssText = "position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:#202124;color:#fff;padding:10px 20px;border-radius:20px;font-size:13px;box-shadow:0 4px 12px rgba(0,0,0,0.25);z-index:100000;transition:opacity 0.25s ease;";
  document.body.appendChild(toast);
  setTimeout(() => { toast.style.opacity = "0"; setTimeout(() => toast.remove(), 260); }, 2500);
}
