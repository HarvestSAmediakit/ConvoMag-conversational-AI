import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import ConvoMagLogo from './ConvoMagLogo';
import {
  Menu, X, Search, User, Home, LayoutGrid, PenTool,
  FileText, BarChart, Settings, Mic, Folder, TrendingUp, Palette, Globe, Library
} from 'lucide-react';

interface GlobalNavigationProps {
  onOpenPricing?: () => void;
}

export default function GlobalNavigation({ onOpenPricing }: GlobalNavigationProps) {
  const navigate = useNavigate();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const navigateStand = [
    {
      label: "Discovery",
      items: [
        { to: "/discovery", icon: Globe, label: "Intelligence Directory" },
        { to: "/catalog", icon: Library, label: "Curated Catalog" },
      ]
    },
    {
      label: "Workspace",
      items: [
        { to: "/publish", icon: PenTool, label: "Publisher Studio" },
        { to: "/marketplace", icon: LayoutGrid, label: "Agent Marketplace" },
      ]
    },
    {
      label: "Tools & Analytics",
      items: [
        { to: "/revenue", icon: TrendingUp, label: "Revenue Intelligence" },
        { to: "/branding", icon: Palette, label: "White Label Identity" },
      ]
    }
  ];

  const featuredPublications = [
    { to: "/reader?pub=mag_harvest_82", label: "Harvest SA (AI Edition)" },
    { to: "/reader?pub=mag_1", label: "Global Finance Review" },
  ];

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      navigate(`/discovery?q=${encodeURIComponent(searchQuery.trim())}`);
      setIsSearchOpen(false);
    }
  };

  return (
    <>
      <header className="fixed top-0 left-0 right-0 z-40 bg-[#0A0A0B]/80 backdrop-blur-xl border-b border-white/5 h-16 flex items-center">
        <div className="w-full px-6 md:px-8 flex items-center justify-between">
          <div className="flex items-center gap-6">
            <button
              onClick={() => setIsMenuOpen(true)}
              className="text-white/60 hover:text-white transition-colors p-1"
            >
              <Menu size={20} strokeWidth={1.5} />
            </button>
            <Link to="/discovery" className="flex items-center gap-3 active:scale-95 transition-transform duration-200">
              <ConvoMagLogo size={24} textColor="light" />
            </Link>
          </div>

          <div className="flex items-center gap-4">
            {isSearchOpen ? (
              <form onSubmit={handleSearch} className="flex flex-1 items-center bg-white/5 rounded-full px-4 py-1.5 border border-white/10 transition-all">
                <Search size={14} className="text-white/40" strokeWidth={2} />
                <input
                  type="text"
                  autoFocus
                  placeholder="Search intelligence..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="bg-transparent border-none text-white text-sm w-full mx-3 focus:outline-none font-medium placeholder-white/30"
                />
                <button type="button" onClick={() => setIsSearchOpen(false)} className="text-white/40 hover:text-white/80 transition-colors">
                  <X size={14} strokeWidth={2} />
                </button>
              </form>
            ) : (
              <button
                onClick={() => setIsSearchOpen(true)}
                className="w-10 h-10 rounded-full flex items-center justify-center text-white/60 hover:text-white transition-colors"
              >
                <Search size={18} strokeWidth={1.5} />
              </button>
            )}
            
            <button
              onClick={onOpenPricing || (() => navigate('/profile'))}
              className="w-10 h-10 rounded-full flex items-center justify-center text-white/60 hover:text-white transition-colors"
            >
              <User size={18} strokeWidth={1.5} />
            </button>
          </div>
        </div>
      </header>

      {/* Global Sidebar Drawer */}
      <AnimatePresence>
        {isMenuOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsMenuOpen(false)}
              className="fixed inset-0 bg-[#0A0A0B]/60 backdrop-blur-sm z-50"
            />
            <motion.div
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', bounce: 0, duration: 0.4 }}
              className="fixed top-0 left-0 bottom-0 w-80 bg-[#0A0A0B] border-r border-white/10 z-50 flex flex-col shadow-2xl"
            >
              <div className="px-8 pt-8 pb-10 flex flex-row items-center justify-between">
                <Link to="/discovery" className="flex items-center gap-2" onClick={() => setIsMenuOpen(false)}>
                  <ConvoMagLogo size={28} textColor="light" />
                </Link>
                <button onClick={() => setIsMenuOpen(false)} className="text-white/40 hover:text-white transition-colors p-2 -mr-2">
                  <X size={20} strokeWidth={1.5} />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto w-full custom-scrollbar">
                <nav className="flex flex-col space-y-10 px-8">
                  {navigateStand.map((group, gIdx) => (
                    <div key={gIdx}>
                      <h3 className="text-[10px] font-bold text-white/30 tracking-[0.2em] uppercase mb-5">{group.label}</h3>
                      <div className="flex flex-col space-y-2">
                        {group.items.map((item, idx) => (
                          <Link
                            key={idx}
                            to={item.to}
                            className="flex items-center gap-4 py-2 text-white/70 hover:text-white transition-colors group w-full"
                            onClick={() => setIsMenuOpen(false)}
                          >
                            <item.icon size={18} strokeWidth={1.5} className="group-hover:scale-110 transition-transform duration-300" />
                            <span className="font-medium text-sm tracking-wide">{item.label}</span>
                          </Link>
                        ))}
                      </div>
                    </div>
                  ))}
                  <div className="pt-4 border-t border-white/5">
                    <h3 className="text-[10px] font-bold text-white/30 tracking-[0.2em] uppercase mb-5">Featured Demostrations</h3>
                    <div className="flex flex-col space-y-4">
                      {featuredPublications.map((item, idx) => (
                        <Link
                          key={idx}
                          to={item.to}
                          className="text-sm font-medium text-white/60 hover:text-white transition-colors tracking-wide"
                          onClick={() => setIsMenuOpen(false)}
                        >
                          {item.label}
                        </Link>
                      ))}
                    </div>
                  </div>
                </nav>
              </div>
              <div className="px-8 py-8 border-t border-white/5 space-y-1">
                <p className="text-[10px] uppercase font-bold tracking-widest text-white/20">ConvoMag OS v2.0</p>
                <p className="text-[10px] uppercase font-bold tracking-widest text-white/20">Cinematic Publishing Engine</p>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
