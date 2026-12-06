---
title: Join a group on ESplit
permalink: /join/
kind: invite
---

<div class="invite" markdown="1">

# Join a group on ESplit

<p id="status">Opening ESplit…</p>

<p><a id="open" class="btn" href="#" style="display:none">Open in ESplit</a></p>

<div id="manual" style="display:none">
  <p>If ESplit didn't open, install it, then open <strong>Groups → Join</strong> and paste this code:</p>
  <code id="code"></code>
  <p><button id="copy" class="btn secondary" type="button">Copy code</button></p>
</div>

<script>
  (function () {
    var m = /[?&]code=([0-9a-fA-F]{64})(?:&|$)/.exec(location.search);
    var status = document.getElementById('status');
    if (!m) {
      status.textContent = 'This invite link is incomplete. Ask for a new one.';
      return;
    }
    var code = m[1].toLowerCase();
    var app = 'esplit://join/' + code;
    var open = document.getElementById('open');
    open.href = app;
    open.style.display = 'inline-flex';
    document.getElementById('code').textContent = code;
    document.getElementById('copy').onclick = function () {
      navigator.clipboard && navigator.clipboard.writeText(code).then(function () {
        document.getElementById('copy').textContent = 'Copied';
      });
    };
    location.href = app;
    setTimeout(function () {
      status.textContent = 'Tap below to open the invite in ESplit.';
      document.getElementById('manual').style.display = 'block';
    }, 1500);
  })();
</script>

</div>
