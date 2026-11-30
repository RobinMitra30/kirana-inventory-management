const fs = require('fs');
let content = fs.readFileSync('src/pages/DeliveryChallansPage.tsx', 'utf8');

const effectCode = `useEffect(() => {
    const params = new URLSearchParams(location.search);
    const statusParam = params.get('status');
    if (statusParam) {
      if (statusParam === 'APPROVED') setFilterStatus('Approved');
      else if (statusParam === 'DISPATCHED') setFilterStatus('In Transit');
      else if (statusParam === 'CLOSED') setFilterStatus('Closed');
      else setFilterStatus(statusParam);
    }
    const typeParam = params.get('type');
    if (typeParam) {
      if (typeParam === 'VENDOR_DELIVERY') setFilterType('Vendor Delivery');
      else if (typeParam === 'INTERNAL_TRANSFER') setFilterType('Internal Transfer');
      else setFilterType(typeParam);
    }
    const dispatchParam = params.get('dispatchDate');
    if (dispatchParam) setFilterDispatchDate(dispatchParam);
    const deliveredParam = params.get('deliveredDate');
    if (deliveredParam) setFilterDeliveredDate(deliveredParam);
  }, [location.search]);`;

content = content.replace(/useEffect\(\(\) => \{\n    const params = new URLSearchParams\(location\.search\);[\s\S]*?\}, \[location\.search\]\);/, effectCode);

// update logic for statusMatch
const filterLogic = `
  const filteredChallans = challans.filter(dc => {
    const searchMatch = 
      dc.dcNumber?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      dc.projectName?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      dc.source?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      dc.destination?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      dc.transporter?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      dc.vehicleNumber?.toLowerCase().includes(searchTerm.toLowerCase());

    const typeMatch = filterType === 'ALL' || dc.dcType === filterType;
    let statusMatch = filterStatus === 'ALL' || dc.status === filterStatus;
    
    // Support Pending Dispatch multiple statuses
    if (filterStatus === 'Approved') {
       statusMatch = dc.status === 'Approved' || dc.status === 'Ready to Dispatch' || dc.status === 'Pending Dispatch' || dc.status === 'Draft';
    }

    const todayStr = new Date().toISOString().split('T')[0];
    const dispatchDateMatch = filterDispatchDate === 'today' ? dc.dispatchDate === todayStr || (dc.dispatchDate && dc.dispatchDate.startsWith(todayStr)) : true;
    const deliveredDateMatch = filterDeliveredDate === 'today' ? dc.deliveredDate === todayStr || (dc.deliveredDate && dc.deliveredDate.startsWith(todayStr)) : true;

    return searchMatch && typeMatch && statusMatch && dispatchDateMatch && deliveredDateMatch;
  });
`;

content = content.replace(/const filteredChallans = challans\.filter[\s\S]*?return searchMatch && typeMatch && statusMatch && dispatchDateMatch && deliveredDateMatch;\n  \}\);/g, filterLogic.trim());

fs.writeFileSync('src/pages/DeliveryChallansPage.tsx', content);
console.log('Fixed URL params parsing');
