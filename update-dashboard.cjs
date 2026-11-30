const fs = require('fs');
let content = fs.readFileSync('src/pages/Dashboard.tsx', 'utf8');

content = content.replace(
  `        {/* Card 1: Total Products */}
        <Card className="rounded-2xl sm:rounded-[2rem] border-none shadow-xl shadow-teal-950/2 bg-white/50 backdrop-blur-md relative overflow-hidden group hover:scale-[1.01] transition-transform">`,
  `        {/* Card 1: Total Products */}
        <Card 
          onClick={() => navigate('/products')}
          className="rounded-2xl sm:rounded-[2rem] border-none shadow-xl shadow-teal-950/2 bg-white/50 backdrop-blur-md relative overflow-hidden group hover:scale-[1.02] hover:shadow-2xl hover:shadow-teal-900/10 transition-all duration-300 cursor-pointer"
        >`
);

content = content.replace(
  `              <Button 
                onClick={() => navigate('/products')}
                className="bg-white/80 text-slate-800 hover:bg-white text-[10px] font-bold border border-white/60 h-7 px-3 rounded-full w-fit shadow-xs transition-colors"
               >`,
  `              <Button 
                onClick={(e) => { e.stopPropagation(); navigate('/products'); }}
                className="bg-white/80 text-slate-800 hover:bg-white text-[10px] font-bold border border-white/60 h-7 px-3 rounded-full w-fit shadow-xs transition-colors"
               >`
);

content = content.replace(
  `        {/* Card 2: Purchase Requisitions */}
        <Card className="rounded-2xl sm:rounded-[2rem] border-none shadow-xl shadow-teal-950/2 bg-white/50 backdrop-blur-md relative overflow-hidden group hover:scale-[1.01] transition-transform">`,
  `        {/* Card 2: Purchase Requisitions */}
        <Card 
          onClick={() => navigate('/requisitions')}
          className="rounded-2xl sm:rounded-[2rem] border-none shadow-xl shadow-teal-950/2 bg-white/50 backdrop-blur-md relative overflow-hidden group hover:scale-[1.02] hover:shadow-2xl hover:shadow-teal-900/10 transition-all duration-300 cursor-pointer"
        >`
);

content = content.replace(
  `        {/* Card 3: Purchase Orders */}
        <Card className="rounded-2xl sm:rounded-[2rem] border-none shadow-xl shadow-teal-950/2 bg-white/50 backdrop-blur-md relative overflow-hidden group hover:scale-[1.01] transition-transform">`,
  `        {/* Card 3: Purchase Orders */}
        <Card 
          onClick={() => navigate('/orders')}
          className="rounded-2xl sm:rounded-[2rem] border-none shadow-xl shadow-teal-950/2 bg-white/50 backdrop-blur-md relative overflow-hidden group hover:scale-[1.02] hover:shadow-2xl hover:shadow-teal-900/10 transition-all duration-300 cursor-pointer"
        >`
);

content = content.replace(
  `        {/* Card 5: Main Warehouse Inventory */}
        <Card className="rounded-2xl sm:rounded-[2rem] border-none shadow-xl shadow-teal-950/2 bg-white/50 backdrop-blur-md relative overflow-hidden group hover:scale-[1.01] transition-transform">`,
  `        {/* Card 5: Main Warehouse Inventory */}
        <Card 
          onClick={() => navigate('/inventory/dashboard')}
          className="rounded-2xl sm:rounded-[2rem] border-none shadow-xl shadow-teal-950/2 bg-white/50 backdrop-blur-md relative overflow-hidden group hover:scale-[1.02] hover:shadow-2xl hover:shadow-teal-900/10 transition-all duration-300 cursor-pointer"
        >`
);

fs.writeFileSync('src/pages/Dashboard.tsx', content);
console.log('Dashboard updated');
