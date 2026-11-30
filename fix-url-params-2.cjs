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
      if (typeParam === 'VENDOR_DELIVERY') setFilterType('Vendor Delivery Challan');
      else if (typeParam === 'INTERNAL_TRANSFER') setFilterType('Internal Delivery Challan');
      else setFilterType(typeParam);
    }
    const dispatchParam = params.get('dispatchDate');
    if (dispatchParam) setFilterDispatchDate(dispatchParam);
    const deliveredParam = params.get('deliveredDate');
    if (deliveredParam) setFilterDeliveredDate(deliveredParam);
  }, [location.search]);`;

content = content.replace(/useEffect\(\(\) => \{\n    const params = new URLSearchParams\(location\.search\);[\s\S]*?\}, \[location\.search\]\);/, effectCode);

fs.writeFileSync('src/pages/DeliveryChallansPage.tsx', content);
console.log('Fixed URL params parsing 2');
