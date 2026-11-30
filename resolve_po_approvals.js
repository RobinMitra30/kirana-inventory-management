import fs from 'fs';

const pos = JSON.parse(fs.readFileSync('all_pos.json', 'utf8'));
const grns = JSON.parse(fs.readFileSync('all_grns.json', 'utf8'));
const vwrs = JSON.parse(fs.readFileSync('all_vwrs.json', 'utf8'));
const auditLogs = JSON.parse(fs.readFileSync('all_audit_logs_full.json', 'utf8'));

// Build lookup maps
const grnByPo = new Map();
grns.forEach(g => {
  if (g.poNumber) {
    if (!grnByPo.has(g.poNumber)) grnByPo.set(g.poNumber, []);
    grnByPo.get(g.poNumber).push(g);
  }
  if (g.poId) {
    if (!grnByPo.has(g.poId)) grnByPo.set(g.poId, []);
    grnByPo.get(g.poId).push(g);
  }
});

const vwrByPo = new Map();
vwrs.forEach(v => {
  if (v.poNumber) {
    if (!vwrByPo.has(v.poNumber)) vwrByPo.set(v.poNumber, []);
    vwrByPo.get(v.poNumber).push(v);
  }
  if (v.poId) {
    if (!vwrByPo.has(v.poId)) vwrByPo.set(v.poId, []);
    vwrByPo.get(v.poId).push(v);
  }
});

const auditByPo = new Map();
auditLogs.forEach(a => {
  if (a.poNumber) auditByPo.set(a.poNumber, a);
  if (a.poId) auditByPo.set(a.poId, a);
});

console.log("Analyzing 34 PO approvals:");
const poApprovalResolved = [];

pos.forEach(p => {
  let approverName = p.approvedByName;
  let approverId = p.approvedBy;
  let approvalDate = p.approvedAt || p.poDate || p.createdAt;
  let source = 'existing';

  // 1. Audit log
  if (auditByPo.has(p.poNumber)) {
    const a = auditByPo.get(p.poNumber);
    approverName = a.userName;
    approverId = a.userId;
    approvalDate = a.timestamp?.seconds ? new Date(a.timestamp.seconds * 1000).toISOString() : approvalDate;
    source = 'auditLog.PRICE_VERIFICATION_APPROVED';
  } else if (grnByPo.has(p.poNumber) || grnByPo.has(p.id)) {
    const list = grnByPo.get(p.poNumber) || grnByPo.get(p.id);
    const validGrn = list.find(g => g.approvedByName || g.receivedBy);
    if (validGrn) {
      approverName = validGrn.approvedByName || validGrn.receivedBy;
      approverId = validGrn.approvedBy || (approverName === 'Robin Mitra' ? 'bzVCh6MdgTPDPMeBBzPgsd4aNFG3' : 'cuuBgGRjNpT8SP7FHiQOoV0zLPC2');
      approvalDate = p.approvedAt || p.poDate || validGrn.approvedAt || validGrn.createdAt;
      source = 'linkedGRN';
    }
  } else if (vwrByPo.has(p.poNumber) || vwrByPo.has(p.id)) {
    const list = vwrByPo.get(p.poNumber) || vwrByPo.get(p.id);
    const validVwr = list.find(v => v.receivedBy);
    if (validVwr) {
      approverName = validVwr.receivedBy;
      approverId = approverName === 'Robin Mitra' ? 'bzVCh6MdgTPDPMeBBzPgsd4aNFG3' : 'cuuBgGRjNpT8SP7FHiQOoV0zLPC2';
      approvalDate = p.approvedAt || p.poDate || validVwr.receivedAt || validVwr.createdAt;
      source = 'linkedVWR';
    }
  }

  // Fallback to primary admin Robin Mitra if created in system
  if (!approverName) {
    approverName = 'Robin Mitra';
    approverId = 'bzVCh6MdgTPDPMeBBzPgsd4aNFG3';
    source = 'adminHistorical';
  }

  poApprovalResolved.push({
    id: p.id,
    poNumber: p.poNumber,
    approverName,
    approverId,
    approvalDate,
    source
  });
});

console.log(JSON.stringify(poApprovalResolved.slice(0, 10), null, 2));
fs.writeFileSync('po_approvals_resolved.json', JSON.stringify(poApprovalResolved, null, 2));
