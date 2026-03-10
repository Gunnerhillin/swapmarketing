// ═══════════════════════════════════════════════════════════════
// Newby Buick GMC — Facebook Content Script v2.3
// Handles: paste-to-composer, group lead scanning
// ═══════════════════════════════════════════════════════════════
(function () {
  "use strict";

  console.log("[GMC] Facebook content script loaded:", location.href);

  var scanInterval = null;
  var scannedPostIds = {};

  chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
    try {
      if (!msg || !msg.action) { sendResponse({ error: "no action" }); return true; }

      switch (msg.action) {
        case "pastePost":
          handlePaste(msg, sendResponse);
          break;
        case "getPageInfo":
          sendResponse({ url: location.href, isFacebook: true, isGroup: isGroupPage(), groupName: getGroupName() });
          break;
        case "scanGroupForLeads":
          handleScan(msg, sendResponse);
          break;
        case "startGroupScan":
          handleStartAutoScan(msg, sendResponse);
          break;
        case "stopGroupScan":
          handleStopAutoScan(sendResponse);
          break;
        default:
          sendResponse({ error: "unknown action" });
      }
    } catch (err) {
      console.error("[GMC] FB script error:", err);
      sendResponse({ error: err.message });
    }
    return true;
  });

  // ── Paste post into Facebook composer ──
  function handlePaste(msg, sendResponse) {
    var body = (msg.data && msg.data.body) || "";
    if (!body) { notify("No post content to paste.", "warning"); sendResponse({ success: false }); return; }

    // Try multiple composer selectors (Facebook changes these)
    var composer = document.querySelector('[role="textbox"][contenteditable="true"]')
      || document.querySelector('[contenteditable="true"][data-lexical-editor]')
      || document.querySelector('div[contenteditable="true"]');

    if (composer) {
      composer.focus();
      // Small delay to let Facebook's editor activate
      setTimeout(function () {
        document.execCommand("insertText", false, body);
        notify("Post pasted! Review and publish.");
        sendResponse({ success: true });
      }, 200);
    } else {
      notify("Click 'Create post' or open the post composer first, then try again.", "warning");
      sendResponse({ success: false, error: "No composer found" });
    }
  }

  // ── Single scan ──
  function handleScan(msg, sendResponse) {
    var keywords = (msg.data && msg.data.keywords) || [];
    console.log("[GMC] Scanning group for leads with", keywords.length, "keywords");
    var leads = scanCurrentPage(keywords);
    console.log("[GMC] Found", leads.length, "leads");
    sendResponse({ success: true, leads: leads });
  }

  // ── Auto scan start ──
  function handleStartAutoScan(msg, sendResponse) {
    var keywords = (msg.data && msg.data.keywords) || [];
    stopAutoScanInternal();
    notify("Lead scanning started for this group.", "success");

    // Immediate first scan
    var initialLeads = scanCurrentPage(keywords);
    if (initialLeads.length > 0) {
      chrome.runtime.sendMessage({ action: "addLeads", data: initialLeads });
      notify(initialLeads.length + " lead" + (initialLeads.length > 1 ? "s" : "") + " found!", "success");
    }

    // Continue every 30s
    scanInterval = setInterval(function () {
      var leads = scanCurrentPage(keywords);
      if (leads.length > 0) {
        chrome.runtime.sendMessage({ action: "addLeads", data: leads }, function (resp) {
          if (resp && resp.added > 0) {
            notify(resp.added + " new lead" + (resp.added > 1 ? "s" : "") + " found!", "success");
          }
        });
      }
    }, 30000);

    sendResponse({ success: true });
  }

  // ── Auto scan stop ──
  function handleStopAutoScan(sendResponse) {
    stopAutoScanInternal();
    sendResponse({ success: true });
  }

  function stopAutoScanInternal() {
    if (scanInterval) {
      clearInterval(scanInterval);
      scanInterval = null;
      notify("Lead scanning stopped.", "info");
    }
  }

  // ── Is this a group page? ──
  function isGroupPage() {
    return location.pathname.startsWith("/groups/");
  }

  // ── Get group name ──
  function getGroupName() {
    if (!isGroupPage()) return "";
    var h1 = document.querySelector("h1 a[href*='/groups/']");
    if (h1) return h1.textContent.trim();
    var title = document.querySelector("h1");
    if (title) return title.textContent.trim();
    return document.title.replace(/ \| Facebook$/, "").trim();
  }

  // ── Scan visible posts on the current page ──
  function scanCurrentPage(keywords) {
    var leads = [];
    var posts = document.querySelectorAll('[role="article"]');

    if (posts.length === 0) {
      posts = document.querySelectorAll('div[data-pagelet*="FeedUnit"]');
    }

    console.log("[GMC] Found", posts.length, "post elements to scan");
    if (!keywords || keywords.length === 0) return leads;

    var kwLower = keywords.map(function (k) { return k.toLowerCase(); });

    for (var i = 0; i < posts.length; i++) {
      var post = posts[i];
      var text = post.innerText || "";
      var textLower = text.toLowerCase();

      if (text.length < 20 || text.length > 5000) continue;

      var matchedKeyword = "";
      for (var j = 0; j < kwLower.length; j++) {
        if (textLower.indexOf(kwLower[j]) !== -1) {
          matchedKeyword = keywords[j];
          break;
        }
      }
      if (!matchedKeyword) continue;

      var snippet = text.substring(0, 300).replace(/\s+/g, " ").trim();
      var authorEl = post.querySelector('a[role="link"] strong, h2 a, h3 a');
      var author = authorEl ? authorEl.textContent.trim() : "Unknown";
      var timeLink = post.querySelector('a[href*="/groups/"][href*="/posts/"], a[href*="permalink"]');
      var postUrl = timeLink ? timeLink.href : "";

      var postId = (author + "|" + snippet.substring(0, 60)).replace(/\s+/g, "_");
      if (scannedPostIds[postId]) continue;
      scannedPostIds[postId] = true;

      var vehicleType = detectVehicleType(textLower);

      leads.push({
        author: author,
        snippet: snippet,
        matchedKeyword: matchedKeyword,
        vehicleType: vehicleType,
        postUrl: postUrl,
        groupName: getGroupName(),
        groupUrl: location.href.split("?")[0],
        pageTitle: document.title
      });
    }
    return leads;
  }

  // ── Detect what type of vehicle they want ──
  function detectVehicleType(text) {
    if (text.indexOf("sierra") !== -1) return "Sierra";
    if (text.indexOf("canyon") !== -1) return "Canyon";
    if (text.indexOf("yukon") !== -1) return "Yukon";
    if (text.indexOf("acadia") !== -1) return "Acadia";
    if (text.indexOf("terrain") !== -1) return "Terrain";
    if (text.indexOf("denali") !== -1) return "Denali";
    if (text.indexOf("enclave") !== -1) return "Enclave";
    if (text.indexOf("envision") !== -1) return "Envision";
    if (text.indexOf("encore") !== -1) return "Encore GX";
    if (text.indexOf("envista") !== -1) return "Envista";
    if (text.indexOf("truck") !== -1) return "trucks";
    if (text.indexOf("suv") !== -1) return "SUVs";
    return "vehicles";
  }

  // ── Notification overlay ──
  function notify(text, type) {
    type = type || "success";
    var old = document.getElementById("gmc-autopilot-notification");
    if (old) old.remove();
    var el = document.createElement("div");
    el.id = "gmc-autopilot-notification";
    el.className = "gmc-notification gmc-notification--" + type;
    el.textContent = text;
    document.body.appendChild(el);
    requestAnimationFrame(function () { el.classList.add("gmc-notification--visible"); });
    setTimeout(function () {
      el.classList.remove("gmc-notification--visible");
      setTimeout(function () { el.remove(); }, 300);
    }, 4000);
  }
})();
