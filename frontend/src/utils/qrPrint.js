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
  const qrImgUrl = `https://api.qrserver.com/v1/create-qr-code/?size=300x300&margin=3&data=${encodeURIComponent(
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
      </div>
    </div>
  `;
}

export function renderIdCardPortraitPrintDocument({ title, cardsHtml, autoPrint = true }) {
  return `
    <!doctype html>
    <html>
      <head>
        <title>${escapePassHtml(title)}</title>
        <style>
          @page {
            size: 55mm 85mm portrait;
            margin: 0;
          }
          *, *::before, *::after {
            box-sizing: border-box;
          }
          body {
            font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
            margin: 0;
            padding: 0;
            background: #ffffff;
            color: #0f172a;
          }
          .pass-card {
            width: 55mm;
            height: 85mm;
            padding: 4mm 3mm;
            background: #ffffff;
            border: 0.35mm solid #059669;
            border-radius: 2.5mm;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: space-between;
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
            gap: 0.7mm;
            flex-shrink: 0;
          }
          .church {
            font-size: 6.5pt;
            font-weight: 800;
            text-transform: uppercase;
            letter-spacing: 0.04em;
            color: #047857;
            line-height: 1.15;
            max-width: 100%;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
          }
          .branch {
            font-size: 5.8pt;
            font-weight: 600;
            color: #475569;
            line-height: 1.15;
            max-width: 100%;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
          }
          .name {
            font-size: 8.8pt;
            font-weight: 700;
            line-height: 1.18;
            color: #0f172a;
            margin-top: 0.5mm;
            max-width: 100%;
            display: -webkit-box;
            -webkit-line-clamp: 2;
            -webkit-box-orient: vertical;
            overflow: hidden;
          }
          .qr-wrap {
            display: flex;
            align-items: center;
            justify-content: center;
            flex-shrink: 0;
          }
          img {
            width: 34mm;
            height: 34mm;
            border: 0.25mm solid #cbd5e1;
            border-radius: 1.4mm;
            padding: 0.6mm;
            background: #ffffff;
            object-fit: contain;
          }
          .card-footer {
            width: 100%;
            display: flex;
            flex-direction: column;
            align-items: center;
            flex-shrink: 0;
          }
          .payload {
            font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
            font-size: 4.9pt;
            line-height: 1.15;
            max-width: 100%;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            background: #f1f5f9;
            padding: 0.8mm 1.4mm;
            border-radius: 1mm;
            color: #0f172a;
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

// Keep alias exported in case any test or caller imports renderCr80LandscapePrintDocument
export const renderCr80LandscapePrintDocument = renderIdCardPortraitPrintDocument;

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
  const printWin = window.open("", "_blank", "width=340,height=520");
  if (!printWin) {
    onError?.("Pop-up blocked. Allow pop-ups to print the member QR pass.");
    return false;
  }

  printWin.document.write(
    renderIdCardPortraitPrintDocument({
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

  const printWin = window.open("", "_blank", "width=380,height=560");
  if (!printWin) {
    onError?.("Pop-up blocked. Allow pop-ups to bulk print member QR passes.");
    return false;
  }

  printWin.document.write(
    renderIdCardPortraitPrintDocument({
      title: `Bulk Member QR Passes (${printableMembers.length})`,
      cardsHtml,
    })
  );
  printWin.document.close();
  return true;
}