const fs = require('fs');
let content = fs.readFileSync('src/pages/DeliveryChallansPage.tsx', 'utf8');

if (!content.includes("import { useNavigate, useLocation }")) {
  content = content.replace("import { useNavigate } from 'react-router-dom';", "import { useNavigate, useLocation } from 'react-router-dom';");
}

if (!content.includes("const location = useLocation();")) {
  content = content.replace("const navigate = useNavigate();", "const navigate = useNavigate();\n  const location = useLocation();");
}

if (!content.includes("const [filterDispatchDate, setFilterDispatchDate] = useState")) {
  content = content.replace(
    "const [filterStatus, setFilterStatus] = useState<string>('ALL');",
    "const [filterStatus, setFilterStatus] = useState<string>('ALL');\n  const [filterDispatchDate, setFilterDispatchDate] = useState<string | null>(null);\n  const [filterDeliveredDate, setFilterDeliveredDate] = useState<string | null>(null);"
  );
}

if (!content.includes("const params = new URLSearchParams(location.search);")) {
  content = content.replace(
    "useEffect(() => {",
    `useEffect(() => {
    const params = new URLSearchParams(location.search);
    const statusParam = params.get('status');
    if (statusParam) setFilterStatus(statusParam);
    const typeParam = params.get('type');
    if (typeParam) setFilterType(typeParam);
    const dispatchParam = params.get('dispatchDate');
    if (dispatchParam) setFilterDispatchDate(dispatchParam);
    const deliveredParam = params.get('deliveredDate');
    if (deliveredParam) setFilterDeliveredDate(deliveredParam);
  }, [location.search]);

  useEffect(() => {`
  );
}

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
    if (filterStatus === 'APPROVED') {
       statusMatch = dc.status === 'APPROVED' || dc.status === 'READY_TO_DISPATCH' || dc.status === 'PENDING_DISPATCH';
    }

    const todayStr = new Date().toISOString().split('T')[0];
    const dispatchDateMatch = filterDispatchDate === 'today' ? dc.dispatchDate === todayStr || (dc.dispatchDate && dc.dispatchDate.startsWith(todayStr)) : true;
    const deliveredDateMatch = filterDeliveredDate === 'today' ? dc.deliveredDate === todayStr || (dc.deliveredDate && dc.deliveredDate.startsWith(todayStr)) : true;

    return searchMatch && typeMatch && statusMatch && dispatchDateMatch && deliveredDateMatch;
  });
`;

content = content.replace(
  /const filteredChallans = challans\.filter[\s\S]*?return searchMatch && typeMatch && statusMatch;\n  }\);/g,
  filterLogic.trim()
);

fs.writeFileSync('src/pages/DeliveryChallansPage.tsx', content);
console.log('DeliveryChallansPage updated');
