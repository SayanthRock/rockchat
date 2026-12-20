"use client";
import { useEffect, useRef, useState } from "react";
import { MessageCircle, Send, ShieldCheck, LogOut, Info } from "lucide-react";
import { onAuthStateChanged, signInWithPopup, signOut, type User } from "firebase/auth";
import { addDoc, collection, limit, onSnapshot, orderBy, query, serverTimestamp, type Timestamp } from "firebase/firestore";
import { auth, db, firebaseConfigured, googleProvider, missingConfig } from "../lib/firebase";

type Msg={id:string;text:string;senderId:string;senderName?:string;createdAt?:Timestamp|null};
export default function Home(){
 const [user,setUser]=useState<User|null>(null); const [ready,setReady]=useState(!firebaseConfigured);
 const [msgs,setMsgs]=useState<Msg[]>([]); const [text,setText]=useState(""); const [error,setError]=useState("");
 const endRef=useRef<HTMLDivElement>(null);
 useEffect(()=>{ if(!auth) return; return onAuthStateChanged(auth,u=>{setUser(u);setReady(true);}); },[]);
 useEffect(()=>{ if(!db||!user){setMsgs([]);return;}
   const q=query(collection(db,"rooms","lobby","messages"),orderBy("createdAt","asc"),limit(200));
   return onSnapshot(q,s=>setMsgs(s.docs.map(d=>({id:d.id,...d.data()} as Msg))),e=>setError(e.message));
 },[user]);
 useEffect(()=>{endRef.current?.scrollIntoView({behavior:"smooth"});},[msgs]);
 async function login(){ if(!auth)return; setError(""); try{await signInWithPopup(auth,googleProvider);}catch(e){setError(e instanceof Error?e.message:"Login failed");} }
 async function send(){ const t=text.trim(); if(!t||!db||!user)return; setText("");
   try{await addDoc(collection(db,"rooms","lobby","messages"),{text:t.slice(0,2000),senderId:user.uid,senderName:user.displayName||"ROCK CHAT user",senderPhoto:user.photoURL||"",createdAt:serverTimestamp()});}
   catch(e){setError(e instanceof Error?e.message:"Send failed");setText(t);} }
 if(!firebaseConfigured) return <main className="app-shell" style={{display:"grid",placeItems:"center",gridTemplateColumns:"1fr"}}>
   <div style={{maxWidth:560,padding:32}}><div className="brand-mark"><span>R</span></div>
   <h1>ROCK CHAT setup needed</h1><p style={{color:"var(--muted)",lineHeight:1.7}}>Firebase is not connected yet, so Google Login and real-time messaging cannot work. Add the Firebase Web App config in Vercel Environment Variables (see README / .env.example), enable Google in Firebase Authentication, publish firestore.rules, then redeploy.</p>
   <p style={{color:"var(--muted)"}}>Missing: {missingConfig.join(", ")}</p></div></main>;
 if(!ready) return <main className="app-shell" style={{display:"grid",placeItems:"center",gridTemplateColumns:"1fr"}}>Loading ROCK CHAT…</main>;
 if(!user) return <main className="app-shell" style={{display:"grid",placeItems:"center",gridTemplateColumns:"1fr"}}>
   <div style={{maxWidth:460,padding:32,textAlign:"center"}}><div className="brand-mark" style={{margin:"0 auto 20px"}}><span>R</span></div>
   <h1>ROCK CHAT</h1><p style={{color:"var(--muted)",lineHeight:1.7}}>Sign in with Google to use real-time messaging.</p>
   {error&&<p role="alert" style={{color:"#ff9a9a"}}>{error}</p>}
   <button className="send-btn" style={{width:"auto",padding:"0 22px",height:48,fontWeight:800}} onClick={login}>Continue with Google</button></div></main>;
 return <main className="app-shell" style={{gridTemplateColumns:"76px 1fr"}}>
  <aside className="rail"><a className="brand-mark" href="#"><span>R</span></a>
   <button className="rail-btn selected" aria-label="Chats"><MessageCircle/></button><div className="rail-spacer"/>
   <button className="rail-btn" aria-label="Sign out" onClick={()=>auth&&signOut(auth)}><LogOut/></button>
   <div className="mini-avatar">{(user.displayName||"R").slice(0,2).toUpperCase()}</div></aside>
  <section className="conversation-panel">
   <header className="conversation-header"><span className="avatar small blue">RC<i/></span>
    <div className="contact-heading"><strong>ROCK CHAT Lobby</strong><span>Real-time · signed in as {user.displayName||user.email}</span></div></header>
   <div className="message-area"><div className="encryption-note"><ShieldCheck size={14}/> Authenticated Firestore room. Not end-to-end encrypted.</div>
    {msgs.length===0&&<div className="empty-search">No messages yet. Send the first one.</div>}
    {msgs.map(m=><div key={m.id} className={`message-row ${m.senderId===user.uid?"mine":""}`}>
      <div className="bubble-wrap">{m.senderId!==user.uid&&<div className="message-meta">{m.senderName||"User"}</div>}
      <div className="bubble">{m.text}</div>
      <div className="message-meta"><time>{m.createdAt?.toDate().toLocaleTimeString("en-IN",{timeZone:"Asia/Kolkata",hour:"2-digit",minute:"2-digit"})||"Sending…"}</time></div></div></div>)}
    <div ref={endRef}/></div>
   {error&&<div className="toast" role="alert"><Info size={15}/>{error}<button onClick={()=>setError("")}>×</button></div>}
   <div className="composer-wrap"><div className="composer">
    <input value={text} maxLength={2000} onChange={e=>setText(e.target.value)} onKeyDown={e=>{if(e.key==="Enter")send();}} placeholder="Write a message..." aria-label="Write a message"/>
    <button className="send-btn" onClick={send} aria-label="Send message"><Send size={17}/></button></div>
    <div className="composer-hint"><span>Enter to send</span><span>Firestore real-time</span></div></div>
  </section></main>;
}
