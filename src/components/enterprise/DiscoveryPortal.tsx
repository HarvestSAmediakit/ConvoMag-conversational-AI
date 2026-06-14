import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  Search, 
  MapPin, 
  Filter, 
  Globe, 
  MessageSquare, 
  TrendingUp,
  Sparkles,
  ArrowRight,
  User,
  Star,
  Play
} from 'lucide-react';
import { motion } from 'framer-motion';

const publications = [
  { id: 'mag_harvest_82', title: 'Harvest SA', vertical: 'Agriculture', subscribers: '1.2k', rating: 4.9, image: 'https://images.unsplash.com/photo-1595974482597-4b8da8879bc5?auto=format&fit=crop&q=80&w=400', logo: 'H', isFeatured: true },
  { id: 'mag_1', title: 'FinTech Pulse', vertical: 'Finance', subscribers: '12k', rating: 4.7, image: 'https://images.unsplash.com/photo-1551288049-bbbda536339a?auto=format&fit=crop&q=80&w=400', logo: 'F', isFeatured: false },
  { id: '2', title: 'Mining Weekly', vertical: 'Resources', subscribers: '4.5k', rating: 4.8, image: 'https://images.unsplash.com/photo-1579308119253-1563f9cdb8df?auto=format&fit=crop&q=80&w=400', logo: 'M', isFeatured: false },
  { id: '3', title: 'Legal Review', vertical: 'Legal', subscribers: '8.1k', rating: 5.0, image: 'https://images.unsplash.com/photo-1589829545856-d10d557cf95f?auto=format&fit=crop&q=80&w=400', logo: 'L', isFeatured: false },
];

export default function DiscoveryPortal() {
  const [searchTerm, setSearchTerm] = useState('');
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-[#0A0A0B] font-sans selection:bg-white/20 py-16 px-6">
      <div className="max-w-6xl mx-auto space-y-20">
        
        {/* Header */}
        <div className="text-center space-y-6 pt-10">
           <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full border border-white/10 text-white/50 text-[10px] font-bold uppercase tracking-[0.2em]">
              <Globe size={12} />
              Global Intelligence Directory
           </div>
           <h1 className="text-5xl md:text-7xl text-white tracking-tight font-serif italic text-balance leading-tight">
              Curated intelligence, <br />
              <span className="font-sans not-italic font-medium text-white/70">now interactive & alive.</span>
           </h1>
        </div>

        {/* Search */}
        <div className="max-w-2xl mx-auto relative group">
           <Search className="absolute left-6 top-1/2 -translate-y-1/2 text-white/30 transition-colors group-focus-within:text-white" size={20} strokeWidth={1.5} />
           <input 
             type="text" 
             placeholder="Search by publication name, vertical, or topic..."
             value={searchTerm}
             onChange={(e) => setSearchTerm(e.target.value)}
             className="w-full pl-14 pr-6 py-5 rounded-full bg-white/5 border border-white/10 focus:outline-none focus:border-white/30 transition-all text-sm font-medium shadow-sm text-white placeholder-white/30"
           />
        </div>

        {/* Featured App Showcase Card */}
        <div className="w-full rounded-3xl bg-zinc-900 border border-white/10 overflow-hidden relative shadow-2xl">
          <div className="absolute inset-0 right-1/2 bg-gradient-to-r from-zinc-900 via-zinc-900 to-transparent z-10" />
          <img 
            src="https://images.unsplash.com/photo-1595974482597-4b8da8879bc5?auto=format&fit=crop&q=80&w=1200" 
            alt="Hero Background" 
            className="absolute inset-0 w-full h-full object-cover opacity-40 mix-blend-overlay"
          />
          <div className="relative z-20 p-8 md:p-16 flex flex-col md:flex-row gap-8 items-center justify-between">
            <div className="space-y-6 max-w-xl">
               <div className="inline-flex items-center gap-2 text-white/60 text-[10px] font-bold uppercase tracking-[0.2em]">
                 <Sparkles size={12} className="text-amber-500" />
                 Editor's Pick
               </div>
               <h2 className="text-4xl md:text-5xl text-white font-serif italic leading-tight">Harvest SA — <br /><span className="font-sans not-italic font-medium">Summer Edition</span></h2>
               <p className="text-white/60 text-lg leading-relaxed font-light">Experience our flagship AI capability. Ask questions about the summer infrastructure index and listen to the dual-host summary podcast.</p>
               
               <button 
                 onClick={() => navigate('/reader?pub=mag_harvest_82')}
                 className="mt-4 flex items-center gap-3 px-8 py-4 bg-white text-black rounded-full font-bold text-sm tracking-wide hover:scale-105 transition-transform"
               >
                  <Play size={16} className="fill-black" />
                  Read this issue with AI
               </button>
            </div>
            {/* Visual Phone/Tablet representation frame could go here instead of pure text, but clean layout works well */}
          </div>
        </div>

        {/* Directory Grid */}
        <div className="space-y-8">
            <div className="flex items-center justify-between">
               <h3 className="text-lg text-white font-serif italic">Trending Publications</h3>
               <button className="flex items-center gap-2 px-4 py-2 rounded-full border border-white/10 text-xs font-bold text-white/50 hover:text-white transition-colors uppercase tracking-widest">
                  <Filter size={14} />
                  Filter
               </button>
            </div>
            
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {publications.filter(p => !p.isFeatured).map((magazine) => (
                <div 
                  key={magazine.id}
                  onClick={() => navigate(`/reader?pub=${magazine.id}`)}
                  className="bg-white/5 rounded-2xl border border-white/5 overflow-hidden group cursor-pointer hover:border-white/20 transition-all hover:-translate-y-1"
                >
                    <div className="h-48 overflow-hidden relative">
                      <img src={magazine.image} alt={magazine.title} className="w-full h-full object-cover transition-transform duration-1000 group-hover:scale-105 opacity-80" />
                    </div>
                    <div className="p-6 space-y-4">
                      <div className="flex items-start justify-between gap-4">
                          <div className="space-y-1">
                             <div className="text-[10px] font-bold text-white/40 uppercase tracking-widest">
                                {magazine.vertical}
                             </div>
                             <h3 className="font-serif italic text-xl text-white leading-tight">{magazine.title}</h3>
                          </div>
                      </div>

                      <p className="text-sm text-white/50 leading-relaxed font-light line-clamp-2">
                        Latest Edition: "The Future of Infrastructure" - Featuring AI Insights from top leads.
                      </p>

                      <div className="pt-4 flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <MessageSquare size={14} className="text-white/30" />
                            <span className="text-[10px] font-bold uppercase text-white/30 tracking-widest">AI ACTIVE</span>
                          </div>
                          <ArrowRight size={16} className="text-white/30 group-hover:text-white transition-colors" />
                      </div>
                    </div>
                </div>
              ))}
            </div>
        </div>

      </div>
    </div>
  );
}
