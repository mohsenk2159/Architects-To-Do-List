"use strict";
// Process-local limits use the socket peer, never a caller-supplied proxy header.
// Admission refuses new buckets at capacity; active account limits are not evicted.
module.exports=function createLoginRate({clock=Date.now,windowMs=15*60e3,maxBuckets=1024}={}){
  const accounts=new Map(),peers=new Map();let saturationLogAt=0;
  function prune(map,stamp){for(const[key,row]of map)if(row.startedAt<=stamp-windowMs)map.delete(key);}
  function bucket(map,key,stamp){prune(map,stamp);let row=map.get(key);if(!row){if(map.size>=maxBuckets)return null;row={startedAt:stamp,failures:0};map.set(key,row);}return row;}
  // Enforce the peer bucket before allocating an account bucket. Only callers
  // that have resolved an active account should consume the bounded account
  // table; arbitrary usernames from one peer must not exhaust it.
  function check(account,peer,trackAccount=true){
    const stamp=clock(),p=bucket(peers,peer,stamp);
    if(!p||p.failures>=40)return false;
    if(!trackAccount)return true;
    const a=bucket(accounts,account,stamp);
    return !!a&&a.failures<10;
  }
  function failure(account,peer,trackAccount=true){
    const stamp=clock(),p=bucket(peers,peer,stamp);
    if(p)p.failures++;
    if(trackAccount){const a=bucket(accounts,account,stamp);if(a)a.failures++;}
  }
  function success(account){accounts.delete(account);}
  // Return true only once for each account/peer lockout window. This lets the
  // caller record the transition without writing a disk event per blocked try.
  function consumeLimitEvent(account,peer,trackAccount=true){
    const stamp=clock();prune(accounts,stamp);prune(peers,stamp);
    const a=accounts.get(account),p=peers.get(peer);let shouldLog=false;
    if(trackAccount&&a&&a.failures>=10&&!a.limitLogged){a.limitLogged=true;shouldLog=true;}
    if(p&&p.failures>=40&&!p.limitLogged){p.limitLogged=true;shouldLog=true;}
    if((!p||trackAccount&&!a)&&stamp>=saturationLogAt){saturationLogAt=stamp+windowMs;shouldLog=true;}
    return shouldLog;
  }
  return{check,failure,success,consumeLimitEvent};
};
