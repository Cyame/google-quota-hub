(() => {
  "use strict";

  function toGb(value, unit) {
    const num = Number(String(value).replace(/,/g, ""));
    if (!Number.isFinite(num)) return null;
    const u = (unit || "GB").toUpperCase();
    if (u === "TB") return Math.round(num * 1024 * 100) / 100;
    if (u === "MB") return Math.round((num / 1024) * 100) / 100;
    return Math.round(num * 100) / 100;
  }

  function toNum(value) {
    const num = Number(String(value).replace(/,/g, ""));
    return Number.isFinite(num) ? Math.round(num * 100) / 100 : null;
  }

  const CURRENCY_SYM = "(?:US\\$|CA\\$|AU\\$|HK\\$|NT\\$|S\\$|JP[¥￥]|CN[¥￥]|RMB|USD|EUR|GBP|JPY|CNY|¥|￥|\\$|€|£|₩)";
  const NUM_PART = "(\\d+(?:,\\d{3})*(?:\\.\\d+)?)";

  function isUsdCurrency(symbol) {
    const s = String(symbol || "").trim().toUpperCase();
    return !s || s === "$" || s === "US$" || s === "USD" || s === "美元";
  }

  function formatMoney(symbol, amount) {
    const sym = String(symbol || "$").trim().replace(/^(?:JP[¥￥]|JPY)$/i, "JPY ").replace(/^(?:CN[¥￥]|CNY|RMB)$/i, "CNY ");
    const isZeroDecimal = /^(?:¥|￥|JPY|₩)$/i.test(sym.trim()) && Number.isInteger(amount);
    const formatted = amount.toLocaleString("en-US", {
      minimumFractionDigits: isZeroDecimal ? 0 : 2,
      maximumFractionDigits: 2,
    });
    return `${sym}${formatted}`;
  }

  function scaleToUsdLimit(rem, total, targetLimitUsd) {
    if (rem === null || total === null || total <= 0) return null;
    const ratio = Math.max(0, Math.min(1, rem / total));
    return Math.round(ratio * targetLimitUsd * 100) / 100;
  }

  function getDeepText(root) {
    const parts = [];
    const seen = new Set();

    function walk(node) {
      if (!node || seen.has(node)) return;
      seen.add(node);

      if (node.nodeType === Node.TEXT_NODE) {
        const val = (node.nodeValue || "").trim();
        if (val) parts.push(val);
        return;
      }

      if (node.nodeType === Node.ELEMENT_NODE) {
        const tag = node.tagName;
        if (tag === "SCRIPT" || tag === "STYLE" || tag === "NOSCRIPT" || tag === "TEMPLATE") return;
        if (node.hidden || (node.hasAttribute && node.hasAttribute("hidden"))) return;
        try {
          const style = window.getComputedStyle(node);
          if (style && (style.display === "none" || style.visibility === "hidden")) return;
        } catch {
          // ignore detached / non-stylable nodes
        }
        if (node.shadowRoot) {
          walk(node.shadowRoot);
        }
      }

      const children = node.childNodes;
      if (children) {
        for (let i = 0; i < children.length; i++) {
          walk(children[i]);
        }
      }
    }

    walk(root);
    return parts.join(" ");
  }

  function getQuotaAriaText() {
    if (!document.body) return "";
    const hints = [];
    const seen = new Set();
    const els = document.body.querySelectorAll("[aria-label], [title]");
    for (let i = 0; i < els.length; i++) {
      const el = els[i];
      const attr = (
        (el.getAttribute("aria-label") || "") +
        " " +
        (el.getAttribute("title") || "")
      ).trim();
      if (
        attr &&
        /(?:credit|点数|积分|计算单元|compute\s*unit|剩余|remaining)/i.test(attr) &&
        !seen.has(attr)
      ) {
        seen.add(attr);
        hints.push(attr);
      }
    }
    return hints.join(" ");
  }

  function getPageText() {
    const bodyText = ((document.body && document.body.innerText) || "").trim();
    const deepText = document.body ? getDeepText(document.body).trim() : "";
    if (!bodyText) return deepText;
    if (bodyText.length < 80 && deepText.length > bodyText.length) {
      return deepText;
    }
    if (deepText.length > bodyText.length + 120) {
      return `${bodyText}\n${deepText}`;
    }
    return bodyText;
  }

  function detectGate(visibleText, fullText) {
    const host = location.hostname;
    const href = location.href;
    const visibleHead = String(visibleText || "").slice(0, 2000);
    const checkHead = visibleHead || String(fullText || "").slice(0, 2000);
    if (host === "accounts.google.com" || href.includes("accounts.google.com/v3/signin")) {
      return "not_logged_in";
    }
    if (
      visibleHead &&
      /未能从\s*www\.gstatic\.com\s*加载|failed to load JavaScript|暂时屏蔽了您的账号或网络|temporarily blocked|too many requests|(?:http|status|error)\s*429|429\s+too\s+many\s+requests/i.test(
        visibleHead
      )
    ) {
      return "network_or_rate_limit";
    }
    // The Flow profile menu has a permanent legal notice below the balance.
    const challengeText = host === "flow.google.com"
      ? checkHead.replace(/(?:本网站受到|本站受|this site is protected by)\s*reCAPTCHA(?:\s*保护)?/gi, "")
      : checkHead;
    if (
      /verify you are human|unusual traffic|recaptcha|i'm not a robot|人机验证/i.test(
        challengeText
      )
    ) {
      return "verification_or_login";
    }
    if (host === "flow.google.com" && /^\/about(?:\/|$)/.test(location.pathname)) {
      return "public_page";
    }
    if (["gemini.google.com", "me.developers.google.com"].includes(host) &&
        /(?:^|\s)(?:登录|Sign in)(?:\s|$)/i.test(visibleHead) &&
        document.querySelector('a[href^="https://accounts.google.com/"]')) {
      return "not_logged_in";
    }
    if (/请登录/i.test(checkHead) && /sign in|登录/i.test(checkHead.slice(0, 800))) {
      return "verification_or_login";
    }
    return null;
  }

  function extractPointActivity(text) {
    // Never infer a balance from purchases, activity entries or offers below the totals.
    const head = text.slice(0, 1600).split(/(?:交易详情|交易日期|交易记录|交易时间|时间戳|(?:您的)?近期活动|最近活动|(?:Your )?Recent activity|Transaction history|Date and time|Activity details)/i)[0]
      .replace(/[\s\u00a0]+/g, " ").trim();
    const items = [];
    const amount = "(\\d{1,3}(?:,\\d{3})+|\\d+)(?![\\d,./%])";
    const balance = "(?:当前余额|可用余额|剩余(?:的)?|余额|可用|remaining|available|balance|left)";
    const categories = [
      ["flow-credits", "(?:Google\\s*)?Flow\\s*(?:credits?|点数|积分)", "Flow"],
      ["extra-ai-credits", "AI\\s*(?:credits?|点数|积分)", "AI"],
    ];
    for (const [id, label, name] of categories) {
      const boundary = "(?=\\s|$|[,，。·])";
      const patterns = [
        label + "\\s*" + balance + "\\s*[:：]?\\s*" + amount + boundary,
        balance + "\\s*" + label + "\\s*[:：]?\\s*" + amount + boundary,
        balance + "\\s*" + amount + "\\s*(?:个|点)?\\s*" + label,
        "(?:^|\\s)" + amount + "\\s*(?:个|点)?\\s*" + label + "\\s*" + balance,
        label + "\\s*[:：]?\\s*" + amount + boundary,
        "(?:^|\\s)" + amount + "\\s*(?:个|点)?\\s*" + label + boundary,
      ];
      for (const pattern of patterns) {
        const match = head.match(new RegExp(pattern, "i"));
        if (!match) continue;
        const remaining = toNum(match[1]);
        if (remaining !== null) {
          items.push({ id, remaining, statusNote: "Google One 点数活动 · " + name + " 余额" });
          break;
        }
      }
    }
    return items;
  }

  function extractGoogleOne(text) {
    const items = [];

    const reversedPatterns = [
      /(\d+(?:,\d{3})*(?:\.\d+)?)\s*(TB|GB|MB)\s*中已使用\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(TB|GB|MB)/i,
      /已使用\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(TB|GB|MB)\s*中的\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(TB|GB|MB)/i,
    ];
    const forwardPatterns = [
      /(\d+(?:,\d{3})*(?:\.\d+)?)\s*(TB|GB|MB)\s*(?:of|\/|共|，共|（共|\(共)\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(TB|GB|MB)/i,
      /已使用\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(TB|GB|MB)[\s\S]{0,16}?(?:共|总计|\/|of)\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(TB|GB|MB)/i,
    ];

    let usedGb = null;
    let limitGb = null;

    for (const pat of reversedPatterns) {
      const m = text.match(pat);
      if (m) {
        const candidateLimit = toGb(m[1], m[2]);
        const candidateUsed = toGb(m[3], m[4]);
        if (candidateLimit !== null && candidateUsed !== null && candidateLimit > 0) {
          limitGb = candidateLimit;
          usedGb = candidateUsed;
          break;
        }
      }
    }

    if (limitGb === null) {
      for (const pat of forwardPatterns) {
        const m = text.match(pat);
        if (m) {
          const candidateUsed = toGb(m[1], m[2]);
          const candidateLimit = toGb(m[3], m[4]);
          if (candidateLimit !== null && candidateUsed !== null && candidateLimit > 0) {
            usedGb = candidateUsed;
            limitGb = candidateLimit;
            break;
          }
        }
      }
    }

    if (usedGb !== null && limitGb !== null && limitGb > 0) {
      const metaMetrics = [];
      // The introductory text names all three services before the shared total.
      // Only accept an amount adjacent to a service's label.
      for (const [label, pattern] of [
        ["Drive", /(?:Google\s*Drive|(?:Google\s*)?云端硬盘)\s*[:：]?\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(TB|GB|MB)/i],
        ["Photos", /(?:Google\s*Photos|(?:Google\s*)?相册)\s*[:：]?\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(TB|GB|MB)/i],
        ["Gmail", /Gmail\s*[:：]?\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(TB|GB|MB)/i],
      ]) {
        const match = text.match(pattern);
        if (match) metaMetrics.push({ label, value: match[1] + " " + match[2].toUpperCase() });
      }

      items.push({
        id: "google-one-storage",
        used: usedGb,
        limit: limitGb,
        metaMetrics,
        statusNote: "已从 Google One 官方页面同步真实存储容量",
      });
    }

    // A membership offer on /ai is not a balance. Match explicit point balances only.
    const pointBalance = text.match(/(?:剩余|可用)\s*(?:AI\s*点数\s*[:：]?\s*(\d+(?:,\d{3})*)|(\d+(?:,\d{3})*)\s*(?:个\s*)?AI\s*点数)/i);
    const creditsRatio =
      text.match(/(?:AI\s*credits?|AI\s*积分|点\s*AI\s*积分)[\s\S]{0,30}?(\d+(?:,\d{3})*(?:\.\d+)?)\s*(?:\/|of|共)\s*(\d+(?:,\d{3})*(?:\.\d+)?)/i) ||
      text.match(/(\d+(?:,\d{3})*(?:\.\d+)?)\s*(?:\/|of|共)\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(?:点\s*)?(?:AI\s*credits?|AI\s*积分)/i);

    if (pointBalance) {
      items.push({
        id: "extra-ai-credits",
        remaining: toNum(pointBalance[1] || pointBalance[2]),
        statusNote: "已从 Google One 同步 AI 点数余额",
      });
    } else if (creditsRatio) {
      const first = toNum(creditsRatio[1]);
      const total = toNum(creditsRatio[2]);
      if (first !== null && total !== null && total > 0) {
        const isRem = /剩余|remaining|left|可用|available/i.test(creditsRatio[0]);
        items.push({
          id: "extra-ai-credits",
          ...(isRem ? { remaining: first } : { used: first }),
          limit: total,
          statusNote: "已从 Google One 同步 AI Credits",
        });
      }
    } else {
      const creditsSingle =
        text.match(/(\d+(?:,\d{3})*(?:\.\d+)?)\s*(?:点\s*)?(?:AI\s*credits?|AI\s*积分)\s*(?:remaining|left|可用|剩余)/i) ||
        text.match(/(?:剩余|可用|remaining|available)[\s\S]{0,20}?(\d+(?:,\d{3})*(?:\.\d+)?)\s*(?:点\s*)?(?:AI\s*credits?|AI\s*积分)/i);
      if (creditsSingle) {
        const rem = toNum(creditsSingle[1]);
        if (rem !== null) {
          items.push({
            id: "extra-ai-credits",
            remaining: rem,
            statusNote: "已从 Google One 同步 AI Credits",
          });
        }
      }
    }

    // 在 one.google.com/ai 页面上识别当前会员方案标识（如 Google AI Pro (5 TB)）
    if (location.pathname.startsWith("/ai")) {
      const planMatch = text.match(/当前方案[\s\S]{0,40}?(Google\s*AI\s*(?:Pro|Ultra)(?:\s*\([^)]+\))?)/i);
      if (planMatch && items.length === 0) {
        items.push({
          id: "google-one-family-pool",
          statusNote: `已确认当前会员方案：${planMatch[1].replace(/\s+/g, " ").trim()}`,
        });
      }
    }

    return items;
  }

  function extractColab(text) {
    const items = [];
    // /signup 是套餐介绍与价格表页，严禁把价格表里的 "$9.99/100 个计算单元" 或 "$49.99/500 个计算单元" 当成用户额度
    if (location.pathname.startsWith("/signup")) {
      const currentCuMatch =
        text.match(/您目前有\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*个计算单元/i) ||
        text.match(/You\s+(?:currently\s+)?have\s+(\d+(?:,\d{3})*(?:\.\d+)?)\s+compute\s+units?/i);
      const hasGoogleAiPlan =
        /当前套餐[\s\S]{0,40}?Google\s*AI/i.test(text) ||
        /Current\s*plan[\s\S]{0,40}?Google\s*AI/i.test(text);

      if (currentCuMatch) {
        const rem = toNum(currentCuMatch[1]);
        if (rem !== null) {
          items.push({
            id: "google-colab-cu",
            remaining: rem,
            ...(rem > 200 ? { limit: rem } : {}),
            statusNote: hasGoogleAiPlan
              ? `已从 Colab 官方页面同步真实余额：剩余 ${rem} CU（Google AI 方案）`
              : `已从 Colab 官方页面同步真实余额：剩余 ${rem} CU`,
          });
          return items;
        }
      }

      if (hasGoogleAiPlan) {
        items.push({
          id: "google-colab-cu",
          used: 0,
          statusNote: "已确认 Google AI 方案 Colab 权益（打开任意笔记本查看资源时自动同步精确 CU）",
        });
      }
      return items;
    }

    const ratio = text.match(
      /(\d+(?:,\d{3})*(?:\.\d+)?)\s*(?:\/|of|共)\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(?:compute\s*units?|计算单元|\bCU\b)/i
    );
    if (ratio) {
      const first = toNum(ratio[1]);
      const limit = toNum(ratio[2]);
      if (first !== null && limit !== null && limit > 0) {
        const isRem = /剩余|remaining|left|available|可用/i.test(ratio[0]);
        items.push({
          id: "google-colab-cu",
          ...(isRem ? { remaining: first } : { used: first }),
          limit,
          statusNote: "已从 Colab 官方页面同步 Compute Units",
        });
        return items;
      }
    }

    const single =
      text.match(/(?:compute\s*units?|计算单元)[\s\S]{0,25}?(\d+(?:,\d{3})*(?:\.\d+)?)/i) ||
      text.match(/(\d+(?:,\d{3})*(?:\.\d+)?)\s*(?:compute\s*units?|计算单元)/i);
    if (single) {
      const val = toNum(single[1]);
      if (val !== null) {
        const isUsed = /used|已用|消耗/i.test(single[0]);
        items.push({
          id: "google-colab-cu",
          ...(isUsed ? { used: val } : { remaining: val }),
          statusNote: "已从 Colab 官方页面同步 Compute Units",
        });
      }
    }
    return items;
  }

  // Only use billing fields. A translated page, IP or browser locale is not a billing country.
  function tagBillingCurrency(items, text) {
    const currency = text.match(/(?:结算币种|结算货币|账单币种|币种|货币|(?:billing\s+)?currency)\s*[:：]?\s*(JPY\b|CNY\b|RMB\b|日元|日圆|人民币|Japanese yen|Chinese yuan)/i)?.[1];
    const country = text.match(/(?:结算国家|账单国家|billing country)(?:\s*\/\s*(?:地区|region))?\s*[:：]?\s*(日本|中国大陆|中国内地|JP\b|CN\b|Japan\b|China\b)/i)?.[1];
    const hint = currency || country;
    const ids = new Set(Array.from(text.matchAll(/billingAccounts\/([0-9a-f]{6}-[0-9a-f]{6}-[0-9a-f]{6})\b/gi), m => m[1].toUpperCase()));
    const account = location.pathname.match(/\/billing\/([0-9a-f]{6}-[0-9a-f]{6}-[0-9a-f]{6})\b/i)?.[1]?.toUpperCase()
      || (ids.size === 1 ? [...ids][0] : undefined);
    for (const item of items) {
      if (!item.metaMetrics?.some(m => /[¥￥]/.test(m.value))) continue;
      if (hint) item.billingCurrency = /^(?:JP|日)/i.test(hint) ? "JPY" : "CNY";
      else if (account) item.billingAccountId = account;
    }
  }

  function extractDeveloperProgram(text) {
    const items = [];
    // 必须命中实质赠金卡片文案，避免仅在导航栏出现 "benefits / 福利" 过早误判
    if (
      !/\$10|10\s*美元|每月\s*(?:US\$|CA\$|AU\$|HK\$|NT\$|S\$|JP¥|CN¥|¥|￥|\$|€|£|₩)\s*\d|cloud\s*credit|云端赠金|剩余赠金|remaining\s*credits?|始终使用此结算账号|Always use this billing account|到期时间|赠金/i.test(
        text
      )
    ) {
      return items;
    }

    const remMatch =
      text.match(new RegExp(`剩余赠金\\s*[:：]\\s*(${CURRENCY_SYM})\\s*${NUM_PART}`, "i")) ||
      text.match(new RegExp(`Remaining\\s*credits?\\s*[:：]?\\s*(${CURRENCY_SYM})\\s*${NUM_PART}`, "i")) ||
      text.match(new RegExp(`(${CURRENCY_SYM})\\s*${NUM_PART}\\s*(?:remaining|left|available|剩余)`, "i")) ||
      text.match(new RegExp(`(?:剩余|可用)\\s*(${CURRENCY_SYM})?\\s*${NUM_PART}\\s*(美元|USD)`, "i"));

    const remSym = remMatch ? remMatch[1] || remMatch[3] || "$" : "$";
    const remVal = remMatch ? toNum(remMatch[2]) : null;

    const monthlyGrantMatch =
      text.match(new RegExp(`每月\\s*(${CURRENCY_SYM})\\s*${NUM_PART}`, "i")) ||
      text.match(new RegExp(`(${CURRENCY_SYM})\\s*${NUM_PART}\\s*(?:monthly|per\\s*month|/\\s*month|每月)`, "i"));
    const grantSym = monthlyGrantMatch ? monthlyGrantMatch[1] : remSym;
    const grantVal = monthlyGrantMatch ? toNum(monthlyGrantMatch[2]) : null;

    const expiryMatch = text.match(/到期时间\s*[:：]\s*([^\s，。]+)/);
    const expirySuffix = expiryMatch ? `（到期：${expiryMatch[1]}）` : "";

    const hasAccountBound = /始终使用此结算账号|Always use this billing account/i.test(text);
    const claimed =
      remVal !== null ||
      hasAccountBound ||
      /claimed|active|redeemed|已领取|已兑换|已激活/i.test(text);

    if (remVal !== null && isUsdCurrency(remSym)) {
      items.push({
        id: "dev-program-credit",
        limit: 10,
        claimedThisMonth: claimed,
        remaining: remVal,
        statusNote: `每月 $10 赠金已生效 · 剩余 $${remVal}${expirySuffix}`,
      });
      return items;
    }

    if (remVal !== null && grantVal !== null && grantVal > 0) {
      const scaledUsd = scaleToUsdLimit(remVal, grantVal, 10);
      const localRemText = formatMoney(remSym, remVal);
      const localGrantText = formatMoney(grantSym, grantVal);
      items.push({
        id: "dev-program-credit",
        limit: 10,
        claimedThisMonth: claimed,
        ...(scaledUsd !== null ? { remaining: scaledUsd } : {}),
        metaMetrics: [{ label: "原币种余额", value: `${localRemText} / ${localGrantText}` }],
        statusNote: `每月赠金已生效 · 剩余 ${localRemText} / ${localGrantText}（按额度比例显示为 $${scaledUsd ?? 0}/$10）${expirySuffix}`,
      });
      return items;
    }

    if (remVal !== null) {
      const localRemText = formatMoney(remSym, remVal);
      items.push({
        id: "dev-program-credit",
        limit: 10,
        claimedThisMonth: claimed,
        metaMetrics: [{ label: "原币种余额", value: localRemText }],
        statusNote: `每月赠金已生效 · 剩余 ${localRemText}${expirySuffix}`,
      });
      return items;
    }

    items.push({
      id: "dev-program-credit",
      limit: 10,
      claimedThisMonth: claimed,
      statusNote: claimed
        ? `已从 Developer Program 确认本月 $10 赠金已领取${expirySuffix}`
        : "已检查 Developer Program 权益页（未检测到已领取标记）",
    });
    return items;
  }

  function extractGcpBilling(text) {
    const items = [];
    const accountMatch =
      text.match(/\b([0-9A-F]{6}-[0-9A-F]{6}-[0-9A-F]{6})\b/) ||
      location.pathname.match(/\/billing\/([0-9A-F]{6}-[0-9A-F]{6}-[0-9A-F]{6})\b/i);
    const discoveredBillingAccountId = accountMatch ? accountMatch[1].toUpperCase() : undefined;

    let hasGcpCredit = false;

    // 1) /billing/<id>/credits 页面：精准匹配 GCP Free Credit（支持 USD 与日元等本地币种）
    const freeCreditRow = text.match(
      new RegExp(
        `(?:GCP\\s*Free\\s*Credit[\\s\\S]{0,60}?|迎新赠金|Welcome\\s+credits?)\\s*(?:可用|Available)\\s+(?:\\d+(?:\\.\\d+)?%\\s+)?(${CURRENCY_SYM})\\s*${NUM_PART}\\s+(${CURRENCY_SYM})\\s*${NUM_PART}`,
        "i"
      )
    );
    if (freeCreditRow) {
      const sym1 = freeCreditRow[1];
      const rem = toNum(freeCreditRow[2]);
      const sym2 = freeCreditRow[3];
      const lim = toNum(freeCreditRow[4]);
      if (rem !== null && lim !== null && lim > 0) {
        hasGcpCredit = true;
        if (isUsdCurrency(sym1) && isUsdCurrency(sym2)) {
          items.push({
            id: "gcp-credits-billing",
            remaining: rem,
            limit: lim,
            statusNote: `GCP 迎新赠金剩余 $${rem.toFixed(2)} / $${lim.toFixed(2)}`,
          });
        } else {
          const scaledUsd = scaleToUsdLimit(rem, lim, 300);
          const localRemText = formatMoney(sym1, rem);
          const localLimText = formatMoney(sym2, lim);
          items.push({
            id: "gcp-credits-billing",
            ...(scaledUsd !== null ? { remaining: scaledUsd } : {}),
            limit: 300,
            metaMetrics: [{ label: "原币种赠金", value: `${localRemText} / ${localLimText}` }],
            statusNote: `GCP 迎新赠金剩余 ${localRemText} / ${localLimText}（按额度比例显示为 $${scaledUsd ?? 0}/$300）`,
          });
        }
      }
    }

    // 2) 同页同步 Google Developer Program premium benefit - CREDIT_TYPE_MONTHLY
    const devBenefitRow = text.match(
      new RegExp(
        `Google\\s*Developer\\s*Program\\s*premium\\s*benefit(?:\\s*-\\s*CREDIT_TYPE_MONTHLY)?[\\s\\S]{0,80}?(?:可用|Available)\\s+(?:\\d+(?:\\.\\d+)?%\\s+)?(${CURRENCY_SYM})\\s*${NUM_PART}\\s+(${CURRENCY_SYM})\\s*${NUM_PART}`,
        "i"
      )
    );
    if (devBenefitRow) {
      const sym1 = devBenefitRow[1];
      const rem = toNum(devBenefitRow[2]);
      const sym2 = devBenefitRow[3];
      const lim = toNum(devBenefitRow[4]);
      if (rem !== null && lim !== null && lim > 0) {
        if (isUsdCurrency(sym1) && isUsdCurrency(sym2)) {
          items.push({
            id: "dev-program-credit",
            remaining: rem,
            limit: lim,
            claimedThisMonth: true,
            statusNote: `已从 GCP 赠金页同步月度赠金：剩余 $${rem.toFixed(2)} / $${lim.toFixed(2)}`,
          });
        } else {
          const scaledUsd = scaleToUsdLimit(rem, lim, 10);
          const localRemText = formatMoney(sym1, rem);
          const localLimText = formatMoney(sym2, lim);
          items.push({
            id: "dev-program-credit",
            ...(scaledUsd !== null ? { remaining: scaledUsd } : {}),
            limit: 10,
            claimedThisMonth: true,
            metaMetrics: [{ label: "原币种余额", value: `${localRemText} / ${localLimText}` }],
            statusNote: `已从 GCP 赠金页同步月度赠金：剩余 ${localRemText} / ${localLimText}（按额度比例显示为 $${scaledUsd ?? 0}/$10）`,
          });
        }
      }
    }

    if (!hasGcpCredit) {
      const remMatch =
        text.match(
          new RegExp(
            `(?:remaining\\s*credit|credits?\\s*remaining|promotional\\s*credits?|剩余赠金|可用赠金|促销赠金)[\\s\\S]{0,25}?(${CURRENCY_SYM})\\s*${NUM_PART}`,
            "i"
          )
        ) ||
        text.match(new RegExp(`(${CURRENCY_SYM})\\s*${NUM_PART}\\s*(?:remaining|left|剩余)`, "i")) ||
        text.match(new RegExp(`(?:赠金|剩余)[\\s\\S]{0,20}?()${NUM_PART}\\s*(?:美元|USD)`, "i"));

      if (remMatch) {
        const sym = remMatch[1] || "$";
        const rem = toNum(remMatch[2]);
        if (rem !== null) {
          if (isUsdCurrency(sym)) {
            items.push({
              id: "gcp-credits-billing",
              remaining: rem,
              statusNote: "已从 GCP Billing 页面同步可见赠金余额",
            });
          } else {
            const localRemText = formatMoney(sym, rem);
            items.push({
              id: "gcp-credits-billing",
              metaMetrics: [{ label: "原币种赠金", value: localRemText }],
              statusNote: `已从 GCP Billing 同步可见赠金余额：${localRemText}`,
            });
          }
        }
      } else {
        // 在结算账号列表页可先读取过去 30 天支出
        const spendMatch =
          text.match(new RegExp(`过去\\s*30\\s*天的支出[\\s\\S]{0,60}?(${CURRENCY_SYM})\\s*${NUM_PART}`, "i")) ||
          text.match(new RegExp(`(?:有效|Active)[\\s\\S]{0,30}?(${CURRENCY_SYM})\\s*${NUM_PART}`, "i"));
        if (spendMatch) {
          const sym = spendMatch[1] || "$";
          const spend = toNum(spendMatch[2]);
          if (spend !== null) {
            const spendText = isUsdCurrency(sym) ? `$${spend}` : formatMoney(sym, spend);
            items.push({
              id: "gcp-credits-billing",
              ...(isUsdCurrency(sym) ? { used: spend } : { metaMetrics: [{ label: "过去30天支出", value: spendText }] }),
              statusNote: discoveredBillingAccountId
                ? `已关联结算账号 ${discoveredBillingAccountId}（过去 30 天支出 ${spendText}）`
                : `已从 GCP Billing 同步过去 30 天支出 ${spendText}`,
            });
          }
        }
      }
    }

    return { items, discoveredBillingAccountId };
  }

  let triedFlowMenu = false;
  function tryFlowMenu() {
    if (triedFlowMenu || location.hostname !== "flow.google.com" || location.pathname !== "/" ||
        document.visibilityState !== "hidden") return false;
    const menus = document.querySelectorAll('button[aria-haspopup="menu"],button[aria-haspopup="true"],button[aria-expanded="false"]');
    const candidates = Array.from(menus).filter(button => {
      if (button.disabled || button.type === "submit" && button.form ||
          button.getAttribute("aria-expanded") === "true" || !button.getClientRects().length) return false;
      const name = (button.getAttribute("aria-label") || button.title || button.querySelector("img")?.alt || "").trim();
      return /^(?:(?:open |show )?(?:google )?(?:account|profile|user)(?: menu| avatar| picture)?|(?:打开)?(?:Google\s*)?(?:账号|帐号|账户|个人资料|用户头像)(?:菜单|头像)?)(?:$|[:：])/i.test(name);
    });
    if (candidates.length !== 1) return false;
    triedFlowMenu = true;
    candidates[0].click();
    return true;
  }

  function extractFlow(text) {
    const items = [];
    const combined = `${text}\n${getQuotaAriaText()}`;
    const isLoading = /正\s*在\s*加\s*载|Loading\.\.\./i.test(text);
    const musicMatch =
      combined.match(/(?:flow\s*music|music\s*credits?|音乐积分)[\s\S]{0,25}?(\d+(?:,\d{3})*)\s*(?:credits?|积分)/i) ||
      combined.match(/(\d+(?:,\d{3})*)\s*(?:music\s*credits?|音乐积分)/i);
    if (musicMatch) {
      const rem = toNum(musicMatch[1]);
      if (rem !== null) {
        items.push({
          id: "flow-music-credits",
          remaining: rem,
          statusNote: "已从 Google Flow 页面同步音乐积分",
        });
      }
    }

    const flowMatch =
      combined.match(/(?:^|\s)(\d+(?:,\d{3})*)\s*(?:个\s*)?(?:Google\s*)?Flow\s*(?:credits?|点数|积分)/i) ||
      combined.match(/(?:flow\s*(?:credits?|点数|积分)|可用积分|剩余积分)\s*(?:remaining|left|余额|剩余)?\s*[:：]?\s*(\d+(?:,\d{3})*)/i);
    if (flowMatch) {
      const rem = toNum(flowMatch[1]);
      if (rem !== null) {
        const following = combined.slice(flowMatch.index + flowMatch[0].length).trimStart();
        const nextResetAt = following.startsWith("重置时间") ? pageReset(following.slice(0, 48), 32 * 24) : undefined;
        items.push({
          id: "flow-credits",
          remaining: rem,
          nextResetAt,
          statusNote: "已从 Google Flow 页面同步创意积分",
        });
      }
    }

    return {
      items,
      loading: isLoading && !items.some((i) => typeof i.remaining === "number"),
    };
  }

  // The clock is shown in the browser's local timezone. Don't guess a reset
  // from the plan if a page omits it, or turn an expired time into a new cycle.
  function pageReset(section, maxHours) {
    const match = section.match(/重置时间\s*[:：]?\s*(?:(\d{1,2})\s*月\s*(\d{1,2})\s*日\s*)?(\d{1,2})[:：](\d{2})(?!\d)/);
    if (!match) return undefined;
    const [, mm, dd, hh, min] = match;
    if ((maxHours > 24 && !mm) || +hh > 23 || +min > 59) return undefined;
    const now = new Date();
    const date = new Date(now);
    if (mm) {
      const nextYear = now.getMonth() === 11 && +mm === 1;
      date.setFullYear(now.getFullYear() + Number(nextYear), +mm - 1, +dd);
      if (date.getMonth() !== +mm - 1 || date.getDate() !== +dd) return undefined;
    }
    date.setHours(+hh, +min, 0, 0);
    if (!mm && date < now) date.setDate(date.getDate() + 1);
    const delta = date.getTime() - now.getTime();
    if (delta < 0 || delta > maxHours * 3600000 + 60000) return undefined;
    return date.toISOString();
  }

  function extractGeminiWeb(text) {
    const usagePage = /\/usage(?:\/|$)/.test(location.pathname);
    if (!usagePage) {
      const dialog = document.querySelector('[role="dialog"], dialog[open]');
      if (!dialog || !/用量限额|Usage limits/i.test(dialog.innerText)) return [];
      text = dialog.innerText;
    } else {
      const main = document.querySelector('main, [role="main"]')?.innerText;
      if (main && /用量限额|Usage limits/i.test(main)) text = main;
    }
    const normalized = text.replace(/\s+/g, " ").replace(/％/g, "%");
    const labels = /(?:当前用量|当前使用量|本次用量|当前时段|本时段|当前会话|5\s*小时(?:用量|限额|使用量)|current usage|current session|5[- ]hour (?:limit|usage)|每周(?:用量限额|限额|用量|上限|使用量)|本周用量|一周用量|weekly (?:limit|usage))/gi;
    const sections = [...normalized.matchAll(labels)];
    const usage = {};
    for (let i = 0; i < sections.length; i++) {
      const label = sections[i];
      const weekly = /周|weekly/i.test(label[0]);
      const key = weekly ? "usagePercentWeek" : "usagePercent5h";
      const part = normalized.slice(label.index + label[0].length, sections[i + 1]?.index).slice(0, 140);
      const hit = part.match(/(\d+(?:\.\d+)?)\s*%/);
      if (!hit || Number(hit[1]) > 100 || usage[key] != null) continue;
      const before = part.slice(0, hit.index);
      const after = part.slice(hit.index + hit[0].length);
      const remaining = /(?:剩余|可用|remaining|left)\s*[:：]?\s*$/i.test(before) ||
        /^\s*(?:remaining|left)\b/i.test(after);
      usage[key] = remaining ? Math.round((100 - Number(hit[1])) * 100) / 100 : Number(hit[1]);
      const reset = pageReset(part, weekly ? 7 * 24 : 5);
      if (reset) usage[weekly ? "resetWeek" : "reset5h"] = reset;
    }
    if (usage.usagePercentWeek != null && usage.usagePercent5h != null) {
      return [{ id: "gemini-web-flagship", ...usage, statusNote: "Gemini 用量限额 · 5 小时和每周已用比例" }];
    }

    const hitLimit = /you['’]ve reached your.*limit|limit reached|已达到.*上限|暂时达到使用上限|try again later/i.test(
      text
    );
    const nearLimit = /almost at your limit|approaching.*limit|即将达到.*上限/i.test(text);
    if (!hitLimit && !nearLimit) return [];
    const tierMatch = text.match(/\b(Pro|Ultra)\b/);
    const tierStr = tierMatch ? `${tierMatch[1]} 会员` : "网页端";

    return [
      {
        id: "gemini-web-flagship",
        statusNote: hitLimit
          ? `已触发限流提示（${tierStr}当前已达周期上限）`
          : `接近周期上限（${tierStr}提示即将达限）`,
      },
    ];
  }

  function extractNotebookLm(text) {
    const matches = text.match(/notebook|笔记本/gi);
    if (!matches) return [];
    const hasPro = /\bPRO\b/.test(text);
    const audioMatch = text.match(/(\d+)\s*(?:\/|of)\s*(\d+)\s*(?:audio\s*overviews?|音频概览)/i);
    if (audioMatch) {
      const used = toNum(audioMatch[1]);
      const limit = toNum(audioMatch[2]);
      if (used !== null && limit !== null) {
        return [
          {
            id: "gemini-notebook",
            used,
            limit,
            statusNote: hasPro
              ? "已确认 Gemini Notebook PRO（已同步 Audio Overviews 配额）"
              : "已从 NotebookLM 同步 Audio Overviews 配额",
          },
        ];
      }
    }
    return [
      {
        id: "gemini-notebook",
        statusNote: hasPro
          ? "已确认 Gemini Notebook PRO 在线"
          : "NotebookLM 已登录在线（未展示精确今日 Audio 计数）",
      },
    ];
  }

  function extractJules(text) {
    const hasPro = /\bPRO\b/.test(text);
    const windDown = /wind down on December 31,\s*2026/i.test(text);
    const dailyLimitMatch = text.match(
      /daily\s*session\s*limit\s*\(\s*(\d+)\s*\/\s*(\d+)\s*\)/i
    );
    if (dailyLimitMatch) {
      const used = toNum(dailyLimitMatch[1]);
      const limit = toNum(dailyLimitMatch[2]);
      if (used !== null && limit !== null) {
        const parts = ["已从 Jules 同步每日会话上限"];
        if (hasPro) parts.push("PRO");
        if (windDown) parts.push("将于 2026-12-31 停服");
        return [
          {
            id: "jules-tasks",
            used,
            limit,
            statusNote: parts.join(" · "),
          },
        ];
      }
    }

    const taskMatch = text.match(/(\d+)\s*(?:\/|of)\s*(\d+)\s*(?:tasks?|任务)/i);
    if (taskMatch) {
      const used = toNum(taskMatch[1]);
      const limit = toNum(taskMatch[2]);
      if (used !== null && limit !== null) {
        return [
          {
            id: "jules-tasks",
            used,
            limit,
            statusNote: "已从 Jules 页面同步任务配额",
          },
        ];
      }
    }
    return [
      {
        id: "jules-tasks",
        statusNote: hasPro ? "Jules PRO 页面已登录在线" : "Jules 页面已登录在线",
      },
    ];
  }

  function buildSnippet(text) {
    return text.replace(/\s+/g, " ").trim().slice(0, 600);
  }

  function extractForCurrentPage(openFlowMenu = false) {
    const visibleText = ((document.body && document.body.innerText) || "").trim();
    const text = getPageText();
    const gate = detectGate(visibleText, text);
    // The usage page also contains the user’s chat titles in its sidebar.
    const snippet = ["gemini.google.com", "flow.google.com"].includes(location.hostname) ||
      (location.hostname === "one.google.com" && /\/ai\/activity(?:\/|$)/.test(location.pathname))
      ? "" : buildSnippet(text);
    if (gate) {
      return {
        skipped: true,
        reason: gate,
        host: location.hostname,
        finalUrl: location.href,
        snippet,
        items: [],
      };
    }

    const host = location.hostname;
    let items = [];
    let discoveredBillingAccountId;
    let loading = false;

    if (host === "one.google.com") {
      items = /\/ai\/activity(?:\/|$)/.test(location.pathname) ? extractPointActivity(text) : extractGoogleOne(text);
    }
    else if (host === "colab.research.google.com") items = extractColab(text);
    else if (host === "developers.google.com" || host === "me.developers.google.com") {
      items = extractDeveloperProgram(text);
      tagBillingCurrency(items, text);
    } else if (host === "console.cloud.google.com") {
      const gcpRes = extractGcpBilling(text);
      items = gcpRes.items;
      tagBillingCurrency(items, text);
      discoveredBillingAccountId = gcpRes.discoveredBillingAccountId;
    } else if (
      host === "flow.google.com" ||
      host === "www.flowmusic.app" ||
      host === "labs.google" ||
      host.endsWith(".labs.google")
    ) {
      const flowRes = extractFlow(text);
      items = flowRes.items;
      loading = flowRes.loading;
      if (openFlowMenu && !items.some(i => i.id === "flow-credits") && tryFlowMenu()) {
        loading = true;
      }
    } else if (host === "gemini.google.com") {
      items = extractGeminiWeb(text);
    } else if (host === "notebook.google.com" || host === "notebooklm.google.com") {
      items = extractNotebookLm(text);
    } else if (host === "jules.google" || host === "jules.google.com") {
      items = extractJules(text);
    }

    return {
      skipped: false,
      host,
      finalUrl: location.href,
      snippet,
      items,
      ...(loading ? { loading: true } : {}),
      ...(discoveredBillingAccountId ? { discoveredBillingAccountId } : {}),
    };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg && msg.type === "EXTRACT_QUOTA") {
      try {
        sendResponse(extractForCurrentPage(msg.openFlowMenu === true));
      } catch (err) {
        sendResponse({
          skipped: true,
          reason: String(err),
          finalUrl: location.href,
          snippet: "",
          items: [],
        });
      }
      return true;
    }
    return false;
  });

  function passiveUpdate() {
    try {
      if (!chrome.runtime?.id) return;
      const result = extractForCurrentPage();
      if (!result.skipped && result.items.length > 0) {
        Promise.resolve(
          chrome.runtime.sendMessage({
            type: "PASSIVE_QUOTA_UPDATE",
            payload: result,
          })
        ).catch(() => {
          // ignore closed port or invalidated extension context
        });
      }
    } catch {
      // ignore passive extraction error
    }
  }
  setTimeout(passiveUpdate, 4000);

  // A user can open the profile menu well after the initial page scan. Only
  // send a measurement, never the menu content or the user's click target.
  if (location.hostname === "flow.google.com" && location.pathname === "/") {
    let pending;
    document.addEventListener?.("click", event => {
      if (!event.isTrusted || document.visibilityState !== "visible" || location.pathname !== "/") return;
      clearTimeout(pending);
      pending = setTimeout(() => {
        if (location.pathname === "/" && /(?:Google\s*)?Flow\s*(?:credits?|点数|积分)/i.test(document.body?.innerText || "")) {
          passiveUpdate();
        }
      }, 800);
    }, true);
  }
})();
