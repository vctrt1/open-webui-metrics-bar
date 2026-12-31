// Minimal IndexedDB test double for the request, cursor and transaction paths
// used by the script. The separate browser check uses native IndexedDB.
module.exports = function storageFixture(){
  const entries=new Map(),prefs=new Map();
  let opened=false,opens=0;
  const localStorage={
    getItem:k=>prefs.get(k)??null,setItem:(k,v)=>prefs.set(k,v),removeItem:k=>prefs.delete(k)
  };
  const db={
    createObjectStore(){return {createIndex(){}}},
    close(){},
    transaction(){
      const tx={};
      const cursor=sorted=>{
        const req={};
        const items=[...entries];
        if(sorted) items.sort((a,b)=>a[1].expires-b[1].expires);
        function next(){
          const [key,value]=items.shift()||[];
          req.result=value?{key:sorted?value.expires:key,value,
            delete:()=>entries.delete(key),update:v=>entries.set(key,v),continue:next}:null;
          req.onsuccess();
        }
        queueMicrotask(next);
        return req;
      };
      tx.objectStore=()=>({
        put:(v,k)=>entries.set(JSON.stringify(k),structuredClone(v)),
        get(k){
          const req={result:entries.get(JSON.stringify(k))};
          queueMicrotask(()=>req.onsuccess());
          return req;
        },
        index:()=>({openCursor:()=>cursor(true)}),
        openCursor:()=>cursor(false),
        delete:k=>entries.delete(JSON.stringify(k)),clear:()=>entries.clear()
      });
      setImmediate(()=>tx.oncomplete());
      return tx;
    }
  };
  const indexedDB={open(){
    opens++;
    const req={result:db};
    queueMicrotask(()=>{
      if(!opened)req.onupgradeneeded();
      opened=true; req.onsuccess();
    });
    return req;
  }};
  return {entries,prefs,localStorage,indexedDB,opens:()=>opens};
};
