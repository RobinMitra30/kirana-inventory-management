import fs from 'fs';

const logs = JSON.parse(fs.readFileSync('./all_audit_logs.json', 'utf8'));
const sorted = logs.sort((a, b) => (b.timestamp?.seconds || 0) - (a.timestamp?.seconds || 0));
console.log("Top 30 most recent audit logs:");
sorted.slice(0, 30).forEach(l => {
  const date = l.timestamp?.seconds ? new Date(l.timestamp.seconds * 1000).toISOString() : (l.createdAt || 'N/A');
  console.log(`[${date}] action=${l.action}, module=${l.module}, admin=${l.adminEmail || l.userName || l.userEmail}, details=${l.details || ''}`);
  if (l.poNumber || l.poId || l.grnNumber || l.grnId || l.flaggedItems) {
    console.log("   Data:", JSON.stringify({ poNumber: l.poNumber, poId: l.poId, grnNumber: l.grnNumber, flagged: l.flaggedItems, reason: l.reason }));
  }
});
