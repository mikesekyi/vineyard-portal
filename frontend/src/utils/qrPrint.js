export function escapePassHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function buildQrPassCardHtml(
  member,
  { organizationName = "The VineYard", branchName = "Main Branch", bulk = false } = {}
) {
  const qrPayload =
    member?.qr_payload || (member?.qr_token ? `VY-MEM:${member.id}:${member.qr_token}` : "");
  if (!qrPayload) return "";

  const fullName = `${member.first_name || ""} ${member.last_name || ""}`.trim() || "Member";
  const statusValue = String(member.membership_status || "active").trim() || "active";
  const qrImgUrl = `https://api.qrserver.com/v1/create-qr-code/?size=280x280&margin=3&data=${encodeURIComponent(
    qrPayload
  )}`;

  return `
    <div class="pass-card${bulk ? " bulk-card" : ""}">
      <div class="card-header">
        <div class="church">${escapePassHtml(organizationName)}</div>
        <div class="branch">(${escapePassHtml(branchName || "Main Branch")})</div>
        <div class="name">${escapePassHtml(fullName)}</div>
      </div>
      <div class="qr-wrap">
        <img src="${qrImgUrl}" alt="QR Code for ${escapePassHtml(fullName)}" />
      </div>
      <div class="card-footer">
        <div class="payload">${escapePassHtml(qrPayload)}</div>
        <div class="status">status: ${escapePassHtml(statusValue)}</div>
      </div>
    </div>
  `;
}

export function renderCr80LandscapePrintDocument({ title, cardsHtml, autoPrint = true }) {
  return `
    <!doctype html>
    <html>
      <head>
        <title>${escapePassHtml(title)}</title>
        <style>
          @page {
            size: 85.6mm 54mm landscape;
            margin: 0;
          }
          * {
            box-sizing: border-box;
          }
          body {
            font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
            margin: 0;
            padding: 0;
            background: #ffffff;
            color: #064e3b;
          }
          .pass-card {
            width: 85.6mm;
            height: 54mm;
            padding: 1.8mm 2.5mm;
            background: #ffffff;
            border: 0.35mm solid #10b981;
            border-radius: 2.2mm;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            gap: 1.2mm;
            text-align: center;
            overflow: hidden;
            page-break-inside: avoid;
            break-inside: avoid;
          }
          .card-header {
            width: 100%;
            display: flex;
            flex-direction: column;
            align-items: center;
            gap: 0.3mm;
            flex-shrink: 0;
          }
          .church {
            font-size: 6.2pt;
            font-weight: 800;
            text-transform: uppercase;
            letter-spacing: 0.04em;
            color: #047857;
            line-height: 1.1;
            max-width: 100%;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
          }
          .branch {
            font-size: 5.8pt;
            font-weight: 600;
            color: #475569;
            line-height: 1.1;
            max-width: 100%;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
          }
          .name {
            font-size: 8.5pt;
            font-weight: 700;
            line-height: 1.15;
            color: #022c22;
            max-width: 100%;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
          }
          .qr-wrap {
            display: flex;
            align-items: center;
            justify-content: center;
            flex-shrink: 0;
          }
          img {
            width: 24.5mm;
            height: 24.5mm;
            border: 0.25mm solid #d1fae5;
            border-radius: 1.2mm;
            padding: 0.4mm;
            background: #fff;
            object-fit: contain;
          }
          .card-footer {
            width: 100%;
            display: flex;
            flex-direction: column;
            align-items: center;
            gap: 0.4mm;
            flex-shrink: 0;
          }
          .payload {
            font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
            font-size: 5.2pt;
            line-height: 1.15;
            max-width: 100%;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            background: #ecfdf5;
            padding: 0.6mm 1.2mm;
            border-radius: 1mm;
            color: #064e3b;
          }
          .status {
            font-size: 5.8pt;
            font-weight: 700;
            color: #047857;
            line-height: 1.1;
          }
          .bulk-card {
            page-break-after: always;
            break-after: page;
          }
          .bulk-card:last-child {
            page-break-after: auto;
            break-after: auto;
          }
        </style>
      </head>
      <body>
        ${cardsHtml}
        <script>
          (function () {
            ${autoPrint ? "" : "return;"}
            var imgs = Array.prototype.slice.call(document.querySelectorAll("img"));
            var done = false;
            function triggerPrint() {
              if (done) return;
              done = true;
              setTimeout(function () { window.print(); }, 180);
            }
            if (imgs.length === 0) {
              triggerPrint();
              return;
            }
            var remaining = imgs.length;
            imgs.forEach(function (img) {
              if (img.complete) {
                remaining -= 1;
                if (remaining <= 0) triggerPrint();
              } else {
                img.addEventListener("load", function () {
                  remaining -= 1;
                  if (remaining <= 0) triggerPrint();
                });
                img.addEventListener("error", function () {
                  remaining -= 1;
                  if (remaining <= 0) triggerPrint();
                });
              }
            });
            setTimeout(triggerPrint, 2500);
          })();
        </script>
      </body>
    </html>
  `;
}

export function printMemberPassWindow({
  member,
  organizationName = "The VineYard",
  branchName = "Main Branch",
  onError,
}) {
  if (!member) return false;
  const qrPayload =
    member.qr_payload || (member.qr_token ? `VY-MEM:${member.id}:${member.qr_token}` : "");
  if (!qrPayload) {
    onError?.("No QR pass payload available for this member.");
    return false;
  }

  const fullName = `${member.first_name || ""} ${member.last_name || ""}`.trim() || "Member";
  const printWin = window.open("", "_blank", "width=460,height=340");
  if (!printWin) {
    onError?.("Pop-up blocked. Allow pop-ups to print the member QR pass.");
    return false;
  }

  printWin.document.write(
    renderCr80LandscapePrintDocument({
      title: `Member QR Pass - ${fullName}`,
      cardsHtml: buildQrPassCardHtml(member, { organizationName, branchName, bulk: false }),
    })
  );
  printWin.document.close();
  return true;
}

export function bulkPrintMemberPassesWindow({
  members = [],
  organizationName = "The VineYard",
  branchNameById = {},
  onError,
}) {
  const printableMembers = (Array.isArray(members) ? members : []).filter(
    (m) => m && (m.qr_payload || (m.id && m.qr_token))
  );
  if (printableMembers.length === 0) {
    onError?.("No members with QR passes available to print.");
    return false;
  }

  const cardsHtml = printableMembers
    .map((m) =>
      buildQrPassCardHtml(m, {
        organizationName,
        branchName: branchNameById?.[String(m.branch_id)] || "Main Branch",
        bulk: true,
      })
    )
    .join("");

  const printWin = window.open("", "_blank", "width=520,height=420");
  if (!printWin) {
    onError?.("Pop-up blocked. Allow pop-ups to bulk print member QR passes.");
    return false;
  }

  printWin.document.write(
    renderCr80LandscapePrintDocument({
      title: `Bulk Member QR Passes (${printableMembers.length})`,
      cardsHtml,
    })
  );
  printWin.document.close();
  return true;
}