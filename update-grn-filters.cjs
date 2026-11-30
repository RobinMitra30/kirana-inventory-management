const fs = require('fs');
let content = fs.readFileSync('src/pages/GRNPage.tsx', 'utf8');

if (!content.includes("import { useParams, useLocation } from 'react-router-dom';")) {
  content = content.replace("import { useParams } from 'react-router-dom';", "import { useParams, useLocation } from 'react-router-dom';");
}

if (!content.includes("const location = useLocation();")) {
  content = content.replace("const { id: projectIdParam } = useParams<{ id: string }>();", "const { id: projectIdParam } = useParams<{ id: string }>();\n  const location = useLocation();");
}

const filterLogic = `
  const params = new URLSearchParams(location.search);
  const statusParam = params.get('status');

  const filteredGrns = grns.filter(g => {
    if (projectIdParam && g.projectId !== projectIdParam) return false;
    if (profile?.role === UserRole.SITE_SUPERVISOR && !(profile.assignedProjects || []).includes(g.projectId)) return false;
    if (statusParam && g.status !== statusParam) return false;
    return true;
  });
`;

content = content.replace(/const filteredGrns = grns\.filter\([\s\S]*?return true;\n  \}\);/g, filterLogic.trim());

fs.writeFileSync('src/pages/GRNPage.tsx', content);
console.log('GRNPage updated');
