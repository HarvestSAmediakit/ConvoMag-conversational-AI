import React from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Play, ArrowRight, Mic, Sparkles, LayoutGrid, Target, BookOpen, Stethoscope, Search, Headphones, Link, Shield, Bot, LayoutTemplate, Briefcase, Zap, Globe, MessageSquare, PieChart, Activity, ShoppingCart, UserCheck, CheckCircle2, FileText, PlayCircle } from 'lucide-react';
import ConvoMagLogo from './shared/ConvoMagLogo';

export default function HomeDashboard() {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-[#050505] text-gray-100 font-sans selection:bg-indigo-500/30 overflow-x-hidden">
      {/* Sticky Header */}
      <header className="fixed top-0 inset-x-0 z-50 bg-[#0A0A0A]/80 backdrop-blur-md border-b border-white/5">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
          <ConvoMagLogo size={24} textColor="light" />
          <div className="flex items-center gap-6">
            <button onClick={() => navigate('/login')} className="text-sm font-medium text-zinc-400 hover:text-white transition-colors">Sign In</button>
            <button onClick={() => navigate('/publish')} className="bg-white text-black px-4 py-2 rounded-full text-sm font-semibold hover:bg-zinc-200 transition-colors">
              Book a Demo
            </button>
          </div>
        </div>
      </header>

      <main className="pt-16 pb-24">
        {/* 1. HERO SECTION */}
        <section className="relative max-w-7xl mx-auto px-6 pt-24 pb-32 text-center">
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[80vw] h-[80vw] max-w-[800px] max-h-[800px] bg-gradient-to-br from-indigo-500/10 to-rose-500/5 rounded-full blur-[120px] pointer-events-none -z-10"></div>
          
          <motion.div
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, delay: 0.15 }}
            className="inline-flex items-center gap-2 px-4 py-2 bg-white/5 border border-white/10 rounded-full text-zinc-300 text-sm font-medium tracking-wide mb-8"
          >
            <Sparkles size={14} className="text-indigo-400" />
            Where Every Publication Finds Its Voice™
          </motion.div>

          <motion.h1 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, delay: 0.2 }}
            className="text-5xl md:text-7xl lg:text-[5.5rem] font-bold tracking-tighter text-transparent bg-clip-text bg-gradient-to-b from-white via-white/90 to-zinc-500 mb-8 max-w-5xl mx-auto leading-[1.1]"
          >
            Transform Publications Into Conversations™
          </motion.h1>

          <motion.p 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, delay: 0.4 }}
            className="text-xl md:text-2xl text-zinc-400 max-w-3xl mx-auto mb-12 leading-relaxed font-serif"
          >
            Your readers are already talking. Your publication should talk back. ConvoMag AI™ transforms magazines, catalogues, reports, and manuals into intelligent conversational experiences.
          </motion.p>

          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, delay: 0.6 }}
            className="flex flex-col sm:flex-row items-center justify-center gap-4"
          >
            <button onClick={() => navigate('/publish')} className="group flex items-center justify-center gap-2 bg-white text-black px-8 py-4 rounded-full text-lg font-semibold hover:scale-105 active:scale-95 transition-all shadow-lg w-full sm:w-auto">
              Book a Demo <ArrowRight className="group-hover:translate-x-1 transition-transform" />
            </button>
            <button onClick={() => navigate('/smart-reader')} className="flex items-center justify-center gap-2 bg-[#0A0A0A] text-white border border-white/10 px-8 py-4 rounded-full text-lg font-medium hover:bg-white/5 transition-all w-full sm:w-auto">
              <Play fill="currentColor" size={16} /> See It In Action
            </button>
          </motion.div>

          {/* Hero Visual Mockup */}
          <motion.div 
            initial={{ opacity: 0, y: 40 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 1, delay: 0.8 }}
            className="mt-20 mx-auto max-w-5xl relative"
          >
            <div className="absolute inset-0 bg-gradient-to-b from-transparent to-[#050505] z-10 pointer-events-none"></div>
            <div className="bg-[#0A0A0A] border border-white/10 rounded-t-[40px] p-4 flex justify-between items-end overflow-hidden shadow-2xl relative h-64 md:h-96">
                <div className="flex w-full items-end justify-center gap-4 md:gap-10 opacity-70">
                    <div className="w-1/4 h-3/4 bg-white/5 border-t border-x border-white/10 rounded-t-2xl flex flex-col items-center justify-center gap-3">
                        <FileText className="text-zinc-500" size={32} />
                        <span className="text-xs font-mono text-zinc-500 uppercase">Magazine Page</span>
                    </div>
                    <div className="w-1/4 h-[85%] bg-indigo-500/10 border-t border-x border-indigo-500/20 rounded-t-2xl flex flex-col items-center justify-center gap-3">
                        <MessageSquare className="text-indigo-400" size={32} />
                        <span className="text-xs font-mono text-indigo-400 uppercase">Voice Conversation</span>
                    </div>
                    <div className="w-1/4 h-full bg-emerald-500/10 border-t border-x border-emerald-500/20 rounded-t-2xl flex flex-col items-center justify-center gap-3 relative">
                        <div className="absolute inset-0 bg-emerald-500/5 animate-pulse rounded-t-2xl"></div>
                        <Mic className="text-emerald-400" size={32} />
                        <span className="text-xs font-mono text-emerald-400 uppercase">AI Podcast</span>
                    </div>
                </div>
            </div>
          </motion.div>
        </section>

        {/* 2. VISION SECTION */}
        <section className="border-t border-white/5 py-32 bg-[#0A0A0A]">
          <div className="max-w-4xl mx-auto px-6 text-center">
            <h2 className="text-3xl md:text-5xl font-bold tracking-tight mb-8">Publishing Was Never Meant To Be One-Way.</h2>
            <div className="space-y-6 text-xl text-zinc-400 font-serif leading-relaxed">
              <p>For decades, great content has been a one-way street: Publisher → Reader.</p>
              <p>The conversation happens elsewhere—if it happens at all. That era is over.</p>
              <p className="text-white font-medium text-2xl mt-8">ConvoMag AI™ creates true dynamic interaction: <br /><span className="text-indigo-400">Publisher ↔ Reader</span></p>
              <p className="text-lg text-zinc-500 max-w-2xl mx-auto mt-6">This isn't a feature upgrade. It's a fundamental shift in what a publication can be. Readers no longer search—they ask. Every article becomes interactive. Every publication finds its voice.</p>
            </div>
          </div>
        </section>

        {/* 3. OUTCOME SECTION */}
        <section className="py-32">
          <div className="max-w-7xl mx-auto px-6">
            <div className="text-center mb-20">
              <h2 className="text-3xl md:text-5xl font-bold tracking-tight mb-6">The Outcomes Publishers Actually Want.</h2>
              <p className="text-xl text-zinc-400 max-w-2xl mx-auto">Focus on business impact. Turn passive reading into active engagement.</p>
            </div>
            
            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
              {[
                { title: "Higher Engagement", desc: "Readers spend 4x longer when they can converse with the material.", icon: Activity },
                { title: "Longer Session Duration", desc: "Interactive podcasts keep listeners engaged deeply into the content.", icon: PlayCircle },
                { title: "More Leads", desc: "Capture intent naturally as users ask specific product questions.", icon: Target },
                { title: "Greater Accessibility", desc: "Voice-first interaction serves every reader, addressing varying needs.", icon: Globe },
                { title: "More Subscriber Value", desc: "Provide an unparalleled experience that drives subscription retention.", icon: UserCheck },
                { title: "New Revenue Streams", desc: "Advertisers pay a premium for custom AI conversational agents.", icon: ShoppingCart },
              ].map((outcome, i) => (
                <div key={i} className="bg-white/5 border border-white/5 p-8 rounded-[32px] hover:bg-white/10 transition-colors">
                  <div className="w-12 h-12 bg-[#0A0A0A] rounded-2xl flex items-center justify-center mb-6 border border-white/10">
                    <outcome.icon className="text-indigo-400" size={24} />
                  </div>
                  <h3 className="text-xl font-bold mb-3">{outcome.title}</h3>
                  <p className="text-zinc-400 leading-relaxed">{outcome.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 4. INTERACTIVE PODCAST SECTION */}
        <section className="py-32 bg-[#0A0A0A] border-y border-white/5 relative overflow-hidden">
          <div className="absolute top-1/2 left-0 -translate-y-1/2 w-1/2 h-[600px] bg-emerald-500/10 rounded-full blur-[120px] pointer-events-none -z-10"></div>
          
          <div className="max-w-7xl mx-auto px-6 grid lg:grid-cols-2 gap-20 items-center">
            <div>
              <div className="inline-block px-4 py-1.5 rounded-full border border-emerald-500/20 bg-emerald-500/10 text-emerald-400 text-xs font-bold tracking-widest uppercase mb-8">
                Signature Feature
              </div>
              <h2 className="text-4xl md:text-6xl font-bold tracking-tight mb-6">Interactive AI Podcasts™</h2>
              <p className="text-xl text-zinc-400 mb-8 leading-relaxed font-serif">
                The future of learning, publishing, and content consumption. 
                Two AI hosts discuss the article. The listener interrupts naturally. 
                The AI responds instantly. The conversation resumes exactly where it stopped.
              </p>
              
              <ul className="space-y-4 mb-10">
                {[
                  "Natural two-voice conversational deep dives",
                  "Interrupt seamlessly using voice commands",
                  "AI instantly references source material",
                  "Resumes narrative without losing context"
                ].map((item, i) => (
                  <li key={i} className="flex items-center gap-3 text-lg text-zinc-300">
                    <CheckCircle2 className="text-emerald-500" size={20} />
                    {item}
                  </li>
                ))}
              </ul>

              <button onClick={() => navigate('/demo')} className="flex items-center gap-2 bg-white text-black px-8 py-4 rounded-full font-bold hover:scale-105 active:scale-95 transition-all">
                <Headphones size={18} /> Experience the Podcast
              </button>
            </div>

            <div className="relative z-10 bg-[#050505] border border-white/10 rounded-[40px] p-10 shadow-2xl overflow-hidden aspect-square flex flex-col justify-between">
              <div className="flex items-center gap-4 mb-10">
                <div className="w-16 h-16 rounded-2xl bg-[#0A0A0A] border border-white/10 flex items-center justify-center">
                  <Mic className="text-emerald-400" size={28} />
                </div>
                <div>
                  <h4 className="font-bold text-xl text-white">Market Analysis 2026</h4>
                  <p className="text-zinc-500">Live AI Hosts</p>
                </div>
              </div>

              <div className="space-y-4">
                <div className="bg-[#0A0A0A] p-4 rounded-2xl border border-white/5 self-start max-w-[80%]">
                  <p className="text-zinc-300 text-sm">"The macroeconomic shifts suggest a tight quarter, but..."</p>
                </div>
                <div className="bg-emerald-500/10 p-4 rounded-2xl border border-emerald-500/20 self-end max-w-[80%] ml-auto">
                  <p className="text-emerald-300 text-sm"><span className="font-bold">You interrupted:</span> "Wait, what does that mean for retail?"</p>
                </div>
                <div className="bg-[#0A0A0A] p-4 rounded-2xl border border-white/5 self-start max-w-[80%]">
                  <p className="text-zinc-300 text-sm">"Great question! Based on page 14 of the report, retail is expected to see a 4% dip before bouncing back in Q3. Shall we continue?"</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 5. INDUSTRY SOLUTIONS SECTION */}
        <section className="py-32">
          <div className="max-w-7xl mx-auto px-6">
            <div className="text-center mb-20">
              <h2 className="text-3xl md:text-5xl font-bold tracking-tight mb-6">Any Publication. Any Industry.</h2>
              <p className="text-xl text-zinc-400 max-w-2xl mx-auto">One platform to transform every sector where content matters.</p>
            </div>

            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-8">
              {[
                { title: "Publishing & Media", desc: "Magazines that discuss their own articles with subscribers.", icon: BookOpen },
                { title: "Education", desc: "Textbooks that act as 24/7 study groups explaining macroeconomics.", icon: LayoutGrid },
                { title: "Healthcare", desc: "Journals answering clinicians' latest protocol questions instantly.", icon: Stethoscope },
                { title: "Legal", desc: "Case files that respond like a senior associate to clarify and cite.", icon: Briefcase },
                { title: "Travel", desc: "Destination catalogues acting as personal travel concierges.", icon: Globe },
                { title: "Finance", desc: "Annual reports briefing stakeholders conversationally.", icon: PieChart },
              ].map((industry, i) => (
                <div key={i} className="group relative p-8 rounded-[32px] bg-[#0A0A0A] border border-white/5 hover:border-indigo-500/30 transition-all cursor-default">
                  <div className="w-12 h-12 bg-white/5 rounded-full flex items-center justify-center mb-6 group-hover:bg-indigo-500/10 transition-colors">
                    <industry.icon className="text-zinc-400 group-hover:text-indigo-400 transition-colors" size={24} />
                  </div>
                  <h3 className="text-xl font-bold mb-3">{industry.title}</h3>
                  <p className="text-zinc-400">{industry.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 6. HOW IT WORKS */}
        <section className="py-32 bg-[#0A0A0A] border-y border-white/5">
          <div className="max-w-7xl mx-auto px-6">
            <div className="text-center mb-20">
              <h2 className="text-3xl md:text-5xl font-bold tracking-tight mb-6">How It Works</h2>
              <p className="text-xl text-zinc-400 max-w-2xl mx-auto">You don't need to understand the engine, just what it does for you.</p>
            </div>

            <div className="grid md:grid-cols-4 gap-8">
              {[
                { step: "Step 1", title: "Upload Content", desc: "PDFs, Magazines, Catalogues, Reports, Manuals." },
                { step: "Step 2", title: "AI Understands", desc: "Extracts articles, captions, footnotes, and tables perfectly." },
                { step: "Step 3", title: "Deploy Anywhere", desc: "Embed on your website, app, or digital magazine portal." },
                { step: "Step 4", title: "Start Conversations", desc: "Voice, Text, Podcasts, and Advertiser Assistants." }
              ].map((item, i) => (
                <div key={i} className="relative">
                  <div className="text-4xl font-black text-white/5 mb-4">{`0${i + 1}`}</div>
                  <h3 className="text-xl font-bold mb-3">{item.title}</h3>
                  <p className="text-zinc-400">{item.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 7. ENTERPRISE FEATURES */}
        <section className="py-32">
          <div className="max-w-7xl mx-auto px-6">
            <div className="flex flex-col md:flex-row justify-between items-end mb-16 gap-8">
              <div>
                <h2 className="text-3xl md:text-5xl font-bold tracking-tight mb-4">Enterprise-Grade Features</h2>
                <p className="text-xl text-zinc-400 max-w-2xl">Secure, scalable, and fully white-labeled for leading publishers.</p>
              </div>
              <button onClick={() => navigate('/publish')} className="shrink-0 text-white font-medium hover:text-indigo-400 transition-colors flex items-center gap-2 border-b border-white/20 pb-1">
                View All Capabilities <ArrowRight size={16} />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
              {[
                "Page-Aware AI", "Interactive AI Podcasts™", "Advertiser AI Agents", "Lead Generation", 
                "Analytics Dashboard", "Multilingual Support", "Voice Interaction", "Secure Knowledge Grounding", 
                "Publisher Controls", "Role-Based Access", "White Label Support", "Enterprise Security"
              ].map((feature, i) => (
                <div key={i} className="bg-[#0A0A0A] border border-white/5 p-6 rounded-2xl flex items-center gap-3">
                  <Shield size={16} className="text-indigo-400 shrink-0" />
                  <span className="font-medium text-zinc-300">{feature}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 8. ADVERTISER MARKETPLACE */}
        <section className="py-32 bg-[#0A0A0A] border-y border-white/5">
          <div className="max-w-7xl mx-auto px-6 text-center">
            <h2 className="text-3xl md:text-5xl font-bold tracking-tight mb-6">Advertiser Marketplace</h2>
            <p className="text-xl text-zinc-400 max-w-3xl mx-auto mb-16">
              Every advertiser can have its own AI expert. Transform display ads into conversational lead generation tools.
            </p>
            
            <div className="grid md:grid-cols-3 gap-8">
               <div className="bg-[#050505] border border-white/10 p-8 rounded-3xl">
                  <Bot size={32} className="text-blue-400 mb-6" />
                  <h3 className="text-xl font-bold mb-3">Croplan Agronomist</h3>
                  <p className="text-zinc-500 text-sm">Answers regional seed questions and captures farmer lead data instantly.</p>
               </div>
               <div className="bg-[#050505] border border-white/10 p-8 rounded-3xl">
                  <Target size={32} className="text-rose-400 mb-6" />
                  <h3 className="text-xl font-bold mb-3">STIHL Equipment Specialist</h3>
                  <p className="text-zinc-500 text-sm">Guides buyers to the right tools based on their specific landscaping needs.</p>
               </div>
               <div className="bg-[#050505] border border-white/10 p-8 rounded-3xl">
                  <PieChart size={32} className="text-amber-400 mb-6" />
                  <h3 className="text-xl font-bold mb-3">Grain Marketing Advisor</h3>
                  <p className="text-zinc-500 text-sm">Translates market data into actionable advice directly from the sponsor's page.</p>
               </div>
            </div>
          </div>
        </section>



        {/* 10. CALL TO ACTION */}
        <section className="py-32 relative">
          <div className="max-w-5xl mx-auto px-6">
            <div className="bg-gradient-to-br from-[#0A0A0A] to-[#111] border border-white/10 rounded-[40px] p-12 md:p-24 text-center relative overflow-hidden">
               <div className="absolute top-0 right-0 w-64 h-64 bg-indigo-500/20 blur-[100px] rounded-full"></div>
               <h2 className="text-4xl md:text-5xl font-bold tracking-tight mb-6 relative z-10">Don't just publish. Converse.</h2>
               <p className="text-xl text-zinc-400 mb-12 relative z-10 max-w-2xl mx-auto">
                 The future of publishing has arrived. And it speaks. Join the category leaders transforming their publications.
               </p>
               <div className="flex flex-col sm:flex-row justify-center gap-4 relative z-10">
                 <button onClick={() => navigate('/publish')} className="bg-white text-black px-10 py-4 rounded-full font-bold hover:bg-zinc-200 transition-colors">
                   Book a Demo
                 </button>
                 <button onClick={() => navigate('/login')} className="bg-white/5 border border-white/10 text-white px-10 py-4 rounded-full font-bold hover:bg-white/10 transition-colors">
                   Publisher Login
                 </button>
               </div>
            </div>
          </div>
        </section>
      </main>

      {/* FOOTER */}
      <footer className="border-t border-white/5 py-12 bg-[#0A0A0A]">
        <div className="max-w-7xl mx-auto px-6 flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="flex items-center gap-2">
            <ConvoMagLogo size={20} textColor="light" />
          </div>
          <div className="text-sm text-zinc-500 flex gap-6">
            <a href="#" className="hover:text-white transition-colors">Privacy</a>
            <a href="#" className="hover:text-white transition-colors">Terms</a>
            <a href="#" className="hover:text-white transition-colors">Contact Enterprise</a>
          </div>
          <p className="text-sm text-zinc-600 font-mono">© 2026 ConvoMag AI. All rights reserved.</p>
        </div>
      </footer>
    </div>
  );
}
