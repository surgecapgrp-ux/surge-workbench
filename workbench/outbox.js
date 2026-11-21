export function openOutbox(){
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('surge-workbench-handoff',2);
    request.onupgradeneeded=()=>{
      const db=request.result;
      const store=db.objectStoreNames.contains('outbox')
        ? request.transaction.objectStore('outbox') : db.createObjectStore('outbox',{keyPath:'id'});
      store.createIndex('sentAt','sentAt');
    };
    request.onsuccess=()=>{const db=request.result;db.onversionchange=()=>db.close();resolve(db);};
    request.onerror=()=>reject(request.error);
    request.onblocked=()=>reject(Error('Close older Workbench tabs and try again.'));
  });
}
