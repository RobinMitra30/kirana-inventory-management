import fs from 'fs';

const logs = JSON.parse(fs.readFileSync('./all_audit_logs.json', 'utf8'));
const manualDeletes = logs.filter(l => l.action === 'MANUAL_DELETE_ALL' || l.action === 'FULL_SYSTEM_RESET');
console.log(`Found ${manualDeletes.length} delete/reset logs:`);
manualDeletes.forEach(l => {
  console.log(JSON.stringify(l, null, 2));
});
