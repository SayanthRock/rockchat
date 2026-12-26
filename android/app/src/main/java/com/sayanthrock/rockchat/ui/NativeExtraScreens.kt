package com.sayanthrock.rockchat.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.Query
import com.sayanthrock.rockchat.data.UserProfile

private data class FeedPost(val id:String,val uid:String,val name:String,val text:String,val likes:List<String>)
private data class Contact(val uid:String,val name:String,val username:String,val online:Boolean)

@Composable fun ContactsScreen(me:UserProfile,onOpenRoom:(String)->Unit){
 var contacts by remember{mutableStateOf<List<Contact>>(emptyList())}; var error by remember{mutableStateOf<String?>(null)}; var query by remember{mutableStateOf("")}
 DisposableEffect(Unit){ val reg=FirebaseFirestore.getInstance().collection("users").limit(200).addSnapshotListener{s,e-> if(e!=null)error=e.message else contacts=s?.documents?.filter{it.id!=me.uid}?.map{Contact(it.id,it.getString("displayName")?:"ROCK CHAT",it.getString("username")?:"",it.getBoolean("online")?:false)}?:emptyList()}; onDispose{reg.remove()} }
 Column(Modifier.fillMaxSize().padding(16.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
  AppHeader("Contacts","Tap a person to start a direct message")
  OutlinedTextField(query,{query=it},label={Text("Search contacts")},modifier=Modifier.fillMaxWidth())
  error?.let{Text(it,color=MaterialTheme.colorScheme.error)}
  LazyColumn(verticalArrangement=Arrangement.spacedBy(8.dp)){ items(contacts.filter{it.name.contains(query,true)||it.username.contains(query,true)}){c->
   Card(Modifier.fillMaxWidth().clickable{ val roomId=listOf(me.uid,c.uid).sorted().joinToString("_"); FirebaseFirestore.getInstance().collection("rooms").document(roomId).set(mapOf("title" to c.name,"type" to "dm","members" to listOf(me.uid,c.uid),"lastAt" to FieldValue.serverTimestamp()),com.google.firebase.firestore.SetOptions.merge()).addOnSuccessListener{onOpenRoom(roomId)}.addOnFailureListener{error=it.message} }){ Column(Modifier.padding(14.dp)){Text(c.name,fontWeight=FontWeight.Bold); if(c.username.isNotBlank())Text("@${c.username}"); Text(if(c.online)"Online" else "Offline",color=RockMuted)} }
  } }
 }
}

@Composable fun FeedScreen(me:UserProfile){
 var posts by remember{mutableStateOf<List<FeedPost>>(emptyList())}; var text by remember{mutableStateOf("")}; var error by remember{mutableStateOf<String?>(null)}
 DisposableEffect(Unit){ val reg=FirebaseFirestore.getInstance().collection("posts").orderBy("createdAt",Query.Direction.DESCENDING).limit(50).addSnapshotListener{s,e-> if(e!=null)error=e.message else posts=s?.documents?.map{FeedPost(it.id,it.getString("uid")?:"",it.getString("name")?:"ROCK CHAT",it.getString("text")?:"",(it.get("likes") as? List<*>)?.filterIsInstance<String>()?:emptyList())}?:emptyList()}; onDispose{reg.remove()} }
 Column(Modifier.fillMaxSize().padding(16.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
  AppHeader("Feed","Posts from ROCK CHAT users")
  OutlinedTextField(text,{text=it},label={Text("Write a post…")},modifier=Modifier.fillMaxWidth())
  Button(onClick={ if(text.isNotBlank()) FirebaseFirestore.getInstance().collection("posts").add(mapOf("uid" to me.uid,"name" to me.displayName,"username" to me.username,"text" to text.trim().take(1000),"likes" to emptyList<String>(),"createdAt" to FieldValue.serverTimestamp())).addOnSuccessListener{text=""}.addOnFailureListener{error=it.message} }){Text("Post")}
  error?.let{Text(it,color=MaterialTheme.colorScheme.error)}
  LazyColumn(verticalArrangement=Arrangement.spacedBy(8.dp)){ items(posts){p-> Card(Modifier.fillMaxWidth()){Column(Modifier.padding(14.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){Text(p.name,fontWeight=FontWeight.Bold);Text(p.text); Row{TextButton(onClick={ val ref=FirebaseFirestore.getInstance().collection("posts").document(p.id); if(me.uid in p.likes)ref.update("likes",FieldValue.arrayRemove(me.uid)) else ref.update("likes",FieldValue.arrayUnion(me.uid)) }){Text("♥ ${p.likes.size}")}; if(p.uid==me.uid)TextButton(onClick={FirebaseFirestore.getInstance().collection("posts").document(p.id).delete()}){Text("Delete")} }}}} }
 }
}

@Composable fun CallsScreen(me:UserProfile){
 var calls by remember{mutableStateOf<List<String>>(emptyList())}; var error by remember{mutableStateOf<String?>(null)}
 DisposableEffect(Unit){ val reg=FirebaseFirestore.getInstance().collection("calls").whereArrayContains("members",me.uid).limit(50).addSnapshotListener{s,e-> if(e!=null)error=e.message else calls=s?.documents?.map{"${it.getString("type")?:"Call"} • ${it.getString("status")?:""}"}?:emptyList()}; onDispose{reg.remove()} }
 Column(Modifier.fillMaxSize().padding(16.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){AppHeader("Calls","Call history"); error?.let{Text(it,color=MaterialTheme.colorScheme.error)}; if(calls.isEmpty())Text("No calls yet. Open a chat to start a call when native calling is enabled.",color=RockMuted); LazyColumn{items(calls){Text(it,Modifier.padding(8.dp))}}}
}

@Composable fun AdminScreen(me:UserProfile){
 var info by remember{mutableStateOf("Checking admin access…")}; var reports by remember{mutableStateOf<List<String>>(emptyList())}
 LaunchedEffect(Unit){ val db=FirebaseFirestore.getInstance(); db.collection("users").limit(200).get().addOnSuccessListener{info="Users loaded: ${it.size()}. Private profiles and E2EE DM text are not shown."}.addOnFailureListener{info=it.message?:"Admin access denied"}
  db.collection("reports").limit(50).get().addOnSuccessListener{s->reports=s.documents.map{it.getString("reason")?:"Report"}} }
 Column(Modifier.fillMaxSize().padding(16.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){AppHeader("Admin","Admin only · enforced by Firestore rules");Text(info);Text("Reports",fontWeight=FontWeight.Bold); if(reports.isEmpty())Text("No reports loaded.",color=RockMuted); LazyColumn{items(reports){Text(it,Modifier.padding(8.dp))}}}
}
