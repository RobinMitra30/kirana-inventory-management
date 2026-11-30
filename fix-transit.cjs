const fs = require('fs');
let content = fs.readFileSync('src/components/DeliveryChallanDashboardWidgets.tsx', 'utf8');
content = content.replace("navigate('/delivery-challans?status=DISPATCHED')", "navigate('/delivery-challans?status=IN_TRANSIT')");
fs.writeFileSync('src/components/DeliveryChallanDashboardWidgets.tsx', content);

let content2 = fs.readFileSync('src/pages/DeliveryChallansPage.tsx', 'utf8');
content2 = content2.replace("else if (statusParam === 'DISPATCHED') setFilterStatus('In Transit');", "else if (statusParam === 'IN_TRANSIT') setFilterStatus('In Transit');");
fs.writeFileSync('src/pages/DeliveryChallansPage.tsx', content2);
