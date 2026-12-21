(function(){
  const MAJOR_SERVICES = ['ICU','GIM','CAR1','CAR2','Resp','Nephro','OP1','OP2','OP3'];
  const REQUIRED_SERVICES = ['Resp','Nephro','ICU','GIM','CAR1','CAR2'];
  const OPTIONAL_OP_SERVICES = ['OP1','OP2','OP3'];
  const ROW_SERVICES = ['ICU','GIM','CAR1','CAR2','Resp','Nephro','OP1','OP2','OP3','Echo','Weekend'];
  const OP_SERVICES = ['OP1','OP2','OP3'];
  const ECHO_ALLOWED = ['ICU','GIM','CAR1','CAR2','OP1','OP2','OP3'];

  function iso(date){ return new Date(date.getTime() - date.getTimezoneOffset()*60000).toISOString().slice(0,10); }
  function parseDate(str){ return new Date(str + 'T12:00:00'); }
  function addDays(date, days){ const d = new Date(date); d.setDate(d.getDate()+days); return d; }
  function monthKey(dateStr){ return dateStr.slice(0,7); }
  function startOfWeekMonday(date){ const d = new Date(date); const day = (d.getDay()+6)%7; return addDays(d, -day); }
  function daterange(start, end){ const arr=[]; let cur=new Date(start); while(cur<=end){ arr.push(new Date(cur)); cur=addDays(cur,1); } return arr; }
  function unique(arr){ return [...new Set(arr)]; }

  function getWeeks(startStr, endStr){
    const start = parseDate(startStr);
    const end = parseDate(endStr);
    const firstMon = startOfWeekMonday(start);
    const weeks = [];
    let cur = new Date(firstMon);
    while(cur <= end){
      const weekStart = iso(cur);
      weeks.push({
        weekStart,
        weekEnd: iso(addDays(cur,4)),
        weekendStart: iso(addDays(cur,5)),
        weekendEnd: iso(addDays(cur,6)),
        month: weekStart.slice(0,7),
        services: Object.fromEntries(MAJOR_SERVICES.concat(['Echo']).map(s => [s,''])),
        weekendOwner: '',
        validation: []
      });
      cur = addDays(cur,7);
    }
    return weeks;
  }

  function getAllPeople(state){ return [...state.physicians, ...state.locums]; }
  function personMap(state){ return Object.fromEntries(getAllPeople(state).map(p => [p.id, p])); }
  function physicianMap(state){ return Object.fromEntries(state.physicians.map(p => [p.id, p])); }
  function getApprovedRequests(state){ return (state.requests || []).filter(r => r.status !== 'denied'); }
  function requestOverlap(r, startStr, endStr){ return !(r.endDate < startStr || r.startDate > endStr); }
  function hasRequest(state, personId, type, startStr, endStr){
    return getApprovedRequests(state).some(r => r.personId === personId && r.type === type && requestOverlap(r, startStr, endStr));
  }
  function hasVacation(state, personId, startStr, endStr){ return hasRequest(state, personId, 'vacation', startStr, endStr); }
  function getLocumById(state, id){ return (state.locums || []).find(l => l.id === id); }

  function canDoService(person, service){
    if(!person) return false;
    if(service === 'Echo') return !!person.echoEligible;
    if(OP_SERVICES.includes(service)) return !!person.opEligible;
    if(service === 'Weekend') return !!person.weekendEligible;
    if(service === 'Night') return !!person.nightEligible;
    return (person.services || []).includes(service);
  }

  function fairnessWeight(person, bucket){
    const w = person?.fairnessWeights || {};
    if(bucket === 'service') return w.weeklyServices || 1;
    if(bucket === 'icu') return w.icu || 1;
    if(bucket === 'weekend') return w.weekends || 1;
    if(bucket === 'night') return w.weekdayCall || 1;
    if(bucket === 'echo') return w.echo || 1;
    return 1;
  }

  function targetPhysicianIdForAssignment(state, ownerId){
    const person = personMap(state)[ownerId];
    if(!person) return null;
    if(person.type !== 'locum') return ownerId;
    if(person.generalLocum) return null;
    return person.coveringPhysician || null;
  }

  function initFairnessStore(state){
    const store = {};
    state.physicians.forEach(p => {
      store[p.id] = {
        id:p.id,
        name:p.name,
        weekends:0,
        nightCalls:0,
        icuWeeks:0,
        weeklyServices:0,
        serviceCounts:{},
        weighted:{ weekends:0, nightCalls:0, icu:0, services:0 }
      };
    });
    return store;
  }

  function addFairnessCharge(state, store, ownerId, kind, service){
    const targetId = targetPhysicianIdForAssignment(state, ownerId);
    if(!targetId || !store[targetId]) return;
    const person = physicianMap(state)[targetId];
    if(kind === 'weekend'){
      store[targetId].weekends += 1;
      store[targetId].weighted.weekends = +(store[targetId].weekends / fairnessWeight(person,'weekend')).toFixed(2);
    } else if(kind === 'night'){
      store[targetId].nightCalls += 1;
      store[targetId].weighted.nightCalls = +(store[targetId].nightCalls / fairnessWeight(person,'night')).toFixed(2);
    } else if(kind === 'service'){
      if(service === 'ICU'){
        store[targetId].icuWeeks += 1;
        store[targetId].weighted.icu = +(store[targetId].icuWeeks / fairnessWeight(person,'icu')).toFixed(2);
      } else {
        store[targetId].weeklyServices += 1;
        store[targetId].weighted.services = +(store[targetId].weeklyServices / fairnessWeight(person,'service')).toFixed(2);
      }
      if(service){ store[targetId].serviceCounts[service] = (store[targetId].serviceCounts[service] || 0) + 1; }
    }
  }

  function summarizeFairness(state, weeks, nights){
    const store = initFairnessStore(state);
    weeks.forEach(week => {
      MAJOR_SERVICES.forEach(service => { if(week.services[service]) addFairnessCharge(state, store, week.services[service], 'service', service); });
      const echo = targetPhysicianIdForAssignment(state,week.services.Echo);
      if(store[echo]) store[echo].serviceCounts.Echo = (store[echo].serviceCounts.Echo || 0)+1;
      if(week.weekendOwner) addFairnessCharge(state, store, week.weekendOwner, 'weekend');
    });
    (nights || []).filter(n => !n.weekend && n.owner).forEach(n => addFairnessCharge(state, store, n.owner, 'night'));
    return Object.values(store).map(item => {
      item.compositeScore = +(
        item.weighted.services + item.weighted.icu + item.weighted.weekends + item.weighted.nightCalls
      ).toFixed(2);
      return item;
    }).sort((a,b) => a.compositeScore - b.compositeScore || a.id.localeCompare(b.id));
  }


  function applyPinnedAssignments(state, weeks, availability){
    const priorWeeks = state.draftWeeks || [];
    const priorMap = Object.fromEntries(priorWeeks.map(w => [w.weekStart, w]));
    weeks.forEach(week => {
      const prior = priorMap[week.weekStart];
      if(!prior) return;
      week.pinnedServices = Object.assign({}, prior.pinnedServices || {});
      Object.keys(week.pinnedServices).forEach(service => {
        if(!week.pinnedServices[service]) return;
        if(isBlockedForServiceRequest(availability, prior.services?.[service], week.weekStart, service)){
          delete week.pinnedServices[service];
          return;
        }
        if(service === 'Weekend') week.weekendOwner = prior.weekendOwner || '';
        else week.services[service] = (prior.services || {})[service] || '';
      });
    });
  }

  function currentScore(store, id, bucket){
    if(!store[id]) return 999;
    if(bucket === 'weekend') return store[id].weighted.weekends;
    if(bucket === 'night') return store[id].weighted.nightCalls;
    if(bucket === 'ICU') return store[id].weighted.icu;
    return store[id].weighted.services;
  }

  function buildAvailability(state, weeks){
    const avail = {};
    getAllPeople(state).forEach(person => {
      avail[person.id] = {};
      weeks.forEach(week => {
        avail[person.id][week.weekStart] = {
          serviceAvailable: !hasVacation(state, person.id, week.weekStart, week.weekEnd),
          nightAvailable: !hasVacation(state, person.id, week.weekStart, week.weekEnd),
          weekendAvailable: !hasVacation(state, person.id, week.weekStart, week.weekendEnd) && !hasRequest(state, person.id,'weekends_off',week.weekendStart, week.weekendEnd) && !hasRequest(state,person.id,'no_call',week.weekendStart,week.weekendEnd),
          respRequested: hasRequest(state, person.id, 'resp_week_request', week.weekStart, week.weekEnd),
          nephroRequested: hasRequest(state, person.id, 'nephro_week_request', week.weekStart, week.weekEnd),
          noGimWeek: hasRequest(state, person.id, 'no_gim_week', week.weekStart, week.weekEnd),
          noIcuWeek: hasRequest(state, person.id, 'no_icu_week', week.weekStart, week.weekEnd)
        };
      });
    });
    return avail;
  }


  function isBlockedForServiceRequest(availability, personId, weekStart, service){
    const av = availability?.[personId]?.[weekStart];
    if(!av) return false;
    if(service === 'GIM' && av.noGimWeek) return true;
    if(service === 'ICU' && av.noIcuWeek) return true;
    return false;
  }

  function peopleAssignedThisWeek(week){
    const ids = {};
    MAJOR_SERVICES.forEach(service => { if(week.services[service]) ids[week.services[service]] = service; });
    return ids;
  }


  function serviceBucketWeight(person, service){
    return service === 'ICU' ? fairnessWeight(person,'icu') : fairnessWeight(person,'service');
  }


  function computeIcuTargetsForRange(state, weeks, store){
    const eligible = state.physicians.filter(p => canDoService(p, 'ICU'));
    const totalEligibleFte = eligible.reduce((sum, p) => sum + Math.max(0.01, p.fte || 1.0), 0) || 1;
    const historicalDone = eligible.reduce((sum, p) => sum + ((store[p.id]?.serviceCounts?.ICU) || 0), 0);
    const blockIcuWeeks = weeks.length;
    const totalIcuWeeks = historicalDone + blockIcuWeeks;
    return Object.fromEntries(
      eligible.map(p => [p.id, totalIcuWeeks * (Math.max(0.01, p.fte || 1.0) / totalEligibleFte)])
    );
  }

  function computeServiceTargets(state, weeks, services){
    const targets = {};
    (services || MAJOR_SERVICES).forEach(service => {
      const eligible = state.physicians.filter(p => canDoService(p, service));
      const totalWeight = eligible.reduce((sum, p) => sum + serviceBucketWeight(p, service), 0) || 1;
      targets[service] = {};
      eligible.forEach(p => {
        targets[service][p.id] = +(weeks.length * serviceBucketWeight(p, service) / totalWeight).toFixed(4);
      });
    });
    return targets;
  }

  function serviceDeficitScore(store, personId, service, targets){
    const target = targets?.[service]?.[personId];
    if(target == null || target <= 0) return 999;
    const current = store[personId]?.serviceCounts?.[service] || 0;
    return +((current) / target).toFixed(4);
  }

  function serviceRecentPenalty(weeks, weekStart, personId, service){
    const idx = weeks.findIndex(w => w.weekStart === weekStart);
    if(idx <= 0) return 0;
    let penalty = 0;
    if(idx-1 >= 0 && weeks[idx-1].services?.[service] === personId) penalty += 0.25;
    if(idx-2 >= 0 && weeks[idx-2].services?.[service] === personId) penalty += 0.15;
    return penalty;
  }

  function overallWeeklyBurden(store, personId){
    if(!store[personId]) return 999;
    return +(store[personId].weighted.services + store[personId].weighted.icu).toFixed(4);
  }

  function opPriorityPenalty(service){
    return service === 'OP1' ? 0 : service === 'OP2' ? 0.2 : 0.4;
  }

  function serviceCandidates(state, availability, week, service, fairnessStore){
    const assigned = peopleAssignedThisWeek(week);
    return state.physicians.filter(p => {
      if(!canDoService(p, service)) return false;
      if(assigned[p.id]) return false;
      if(!availability[p.id][week.weekStart].serviceAvailable) return false;
      if(isBlockedForServiceRequest(availability, p.id, week.weekStart, service)) return false;
          // Simple BB rule: BB can only do ICU on weeks where BB is already assigned Resp.
          if(service === 'ICU' && p.id === 'BB' && week.services?.Resp !== 'BB') return false;
      return true;
    }).sort((a,b) => {
      const aPref = service === 'Resp' ? (availability[a.id][week.weekStart].respRequested ? -1 : 0)
        : service === 'Nephro' ? (availability[a.id][week.weekStart].nephroRequested ? -1 : 0) : 0;
      const bPref = service === 'Resp' ? (availability[b.id][week.weekStart].respRequested ? -1 : 0)
        : service === 'Nephro' ? (availability[b.id][week.weekStart].nephroRequested ? -1 : 0) : 0;
      if(aPref !== bPref) return aPref - bPref;
      const as = currentScore(fairnessStore, a.id, service);
      const bs = currentScore(fairnessStore, b.id, service);
      if(as !== bs) return as - bs;
      return a.id.localeCompare(b.id);
    });
  }

  function addAssignmentChargeSimple(store, state, ownerId, kind, service){
    const targetId = targetPhysicianIdForAssignment(state, ownerId) || ownerId;
    if(!store[targetId]) return;
    const person = physicianMap(state)[targetId];
    if(kind === 'weekend'){
      store[targetId].weekends += 1;
      store[targetId].weighted.weekends = +(store[targetId].weekends / fairnessWeight(person,'weekend')).toFixed(2);
    } else if(kind === 'night'){
      store[targetId].nightCalls += 1;
      store[targetId].weighted.nightCalls = +(store[targetId].nightCalls / fairnessWeight(person,'night')).toFixed(2);
    } else if(kind === 'service'){
      if(service === 'ICU'){
        store[targetId].icuWeeks += 1;
        store[targetId].weighted.icu = +(store[targetId].icuWeeks / fairnessWeight(person,'icu')).toFixed(2);
      } else {
        store[targetId].weeklyServices += 1;
        store[targetId].weighted.services = +(store[targetId].weeklyServices / fairnessWeight(person,'service')).toFixed(2);
      }
    }
  }




  function seedLocumWeeklyCoverage(state, weeks, availability, store){
    const weekMap = Object.fromEntries(weeks.map(w => [w.weekStart, w]));
    (state.locums || []).forEach(locum => {
      (locum.weeklyCoverage || []).forEach(entry => {
        const week = weekMap[entry.weekStart];
        if(!week || week.locked) return;
        if(!availability[locum.id]?.[week.weekStart]?.serviceAvailable) return;
        (entry.services || []).forEach(service => {
          if(!MAJOR_SERVICES.includes(service) || isBlockedForServiceRequest(availability,locum.id,week.weekStart,service)) return;
          if(!week.services[service] && !week.pinnedServices?.[service]){
            week.services[service] = locum.id;
            addAssignmentChargeSimple(store, state, locum.id, 'service', service);
          }
        });
      });
    });
  }

  function seedLocumWeekends(state, weeks, availability, store){
    const weekMap = Object.fromEntries(weeks.map(w => [w.weekendStart, w]));
    (state.locums || []).forEach(locum => {
      (locum.weekendDates || []).forEach(date => {
        const week = weekMap[date];
        if(!week || week.locked) return;
        if(!availability[locum.id]?.[week.weekStart]?.weekendAvailable) return;
        if(!week.weekendOwner && !week.pinnedServices?.Weekend){
          week.weekendOwner = locum.id;
          addAssignmentChargeSimple(store, state, locum.id, 'weekend');
        }
      });
    });
  }

  function seedLocumNightCalls(state, weeks, availability, store, out, map, perMonth, perWeek){
    const validDates = new Set();
    weeks.forEach(week => {
      const mon = parseDate(week.weekStart);
      for(let i=0;i<5;i++) validDates.add(iso(addDays(mon,i)));
    });
    (state.locums || []).forEach(locum => {
      (locum.callDates || []).forEach(date => {
        if(!validDates.has(date)) return;
        const week = weeks.find(w => date >= w.weekStart && date <= w.weekEnd);
        if(!week || week.locked) return;
        if(!availability[locum.id]?.[week.weekStart]?.nightAvailable) return;
        if(['no_call','no_night_call'].some(type => hasRequest(state,locum.id,type,date,date))) return;
        const month = monthKey(date);
        if(map[date]) return;
        out.push({ date, owner: locum.id, weekend:false, weekStart:week.weekStart });
        map[date] = locum.id;
        perMonth[`${locum.id}:${month}`] = (perMonth[`${locum.id}:${month}`]||0)+1;
        perWeek[`${locum.id}:${week.weekStart}`] = (perWeek[`${locum.id}:${week.weekStart}`]||0)+1;
        addAssignmentChargeSimple(store, state, locum.id, 'night');
      });
    });
  }

function enforceHardNoGimNoIcuBlocks(state, weeks, availability){
  // Final safety guard: No GIM Week and No ICU Week are absolute blocks for those services only.
  ['ICU','GIM'].forEach(service => {
    weeks.forEach((week, idx) => {
      const owner = (week.services || {})[service] || '';
      if(!owner || week.locked || week.pinnedServices?.[service]) return;
      if(!isBlockedForServiceRequest(availability, owner, week.weekStart, service)) return;

      console.warn(`Blocked invalid ${service} assignment: ${owner} on ${week.weekStart}`);
      week.services[service] = '';
      const assigned = peopleAssignedThisWeek(week);
      const prevOwner = idx > 0 ? weeks[idx-1].services?.[service] : '';
      const prev2Owner = idx > 1 ? weeks[idx-2].services?.[service] : '';

      const replacement = state.physicians
        .filter(p => {
          if(!canDoService(p, service) || (service === 'ICU' && p.id === 'BB')) return false;
          if(assigned[p.id]) return false;
          if(!availability[p.id]?.[week.weekStart]?.serviceAvailable) return false;
          if(isBlockedForServiceRequest(availability, p.id, week.weekStart, service)) return false;
          return true;
        })
        .sort((a,b) => {
          const aRecent = (a.id === prevOwner || a.id === prev2Owner) ? 0.5 : 0;
          const bRecent = (b.id === prevOwner || b.id === prev2Owner) ? 0.5 : 0;
          if(aRecent !== bRecent) return aRecent - bRecent;
          return a.id.localeCompare(b.id);
        })[0];

      if(replacement) week.services[service] = replacement.id;
    });
  });
}

function assignMajorServices(state, weeks, availability){
    const store = initFairnessStore(state);
    seedLocumWeeklyCoverage(state, weeks, availability, store);
    const requiredTargets = computeServiceTargets(state, weeks, REQUIRED_SERVICES);
    const icuTargets = computeIcuTargetsForRange(state, weeks, store);

    REQUIRED_SERVICES.forEach(service => {
      weeks.forEach((week, idx) => {
        if(week.locked || week.services[service] || week.pinnedServices?.[service]) return;
        const assigned = peopleAssignedThisWeek(week);
        const candidates = state.physicians.filter(p => {
          if(!canDoService(p, service)) return false;
          if(isBlockedForServiceRequest(availability,p.id,week.weekStart,service)) return false;
          // BB ICU is allocated only by the capped Resp pairing pass below.
          if(service === 'ICU' && p.id === 'BB') return false;
          if(assigned[p.id]) return false;
          if(!availability[p.id][week.weekStart].serviceAvailable) return false;
          return true;
        }).sort((a,b) => {
          const aPref = service === 'Resp' ? (availability[a.id][week.weekStart].respRequested ? -1 : 0)
            : service === 'Nephro' ? (availability[a.id][week.weekStart].nephroRequested ? -1 : 0) : 0;
          const bPref = service === 'Resp' ? (availability[b.id][week.weekStart].respRequested ? -1 : 0)
            : service === 'Nephro' ? (availability[b.id][week.weekStart].nephroRequested ? -1 : 0) : 0;
          if(aPref !== bPref) return aPref - bPref;

          const aDef = serviceDeficitScore(store, a.id, service, requiredTargets) + serviceRecentPenalty(weeks, week.weekStart, a.id, service);
          const bDef = serviceDeficitScore(store, b.id, service, requiredTargets) + serviceRecentPenalty(weeks, week.weekStart, b.id, service);
          if(aDef !== bDef) return aDef - bDef;

          const aOverall = overallWeeklyBurden(store, a.id);
          const bOverall = overallWeeklyBurden(store, b.id);
          if(aOverall !== bOverall) return aOverall - bOverall;

          return a.id.localeCompare(b.id);
        });
        if(candidates[0]){
          week.services[service] = candidates[0].id;
          addAssignmentChargeSimple(store, state, candidates[0].id, 'service', service);
        }
      });
    });


    // Add capped ICU coverage only to existing BB Resp weeks.
    (function ensureBBGetsLimitedIcuOnRespWeeks(){
      const bb = state.physicians.find(p => p.id === 'BB');
      if(!bb || !canDoService(bb, 'ICU') || !canDoService(bb, 'Resp')) return;

      function countService(ownerId, service){
        return weeks.reduce((sum, week) => sum + ((week.services || {})[service] === ownerId ? 1 : 0), 0);
      }
      function decrementService(ownerId, service){
        if(!ownerId || !store[ownerId]) return;
        store[ownerId].serviceCounts = store[ownerId].serviceCounts || {};
        store[ownerId].serviceCounts[service] = Math.max(0, (store[ownerId].serviceCounts[service] || 0) - 1);
        const person = physicianMap(state)[ownerId];
        if(service === 'ICU'){
          store[ownerId].icuWeeks = Math.max(0, (store[ownerId].icuWeeks || 0) - 1);
          store[ownerId].weighted.icu = +(store[ownerId].icuWeeks / fairnessWeight(person,'icu')).toFixed(2);
        } else {
          store[ownerId].weeklyServices = Math.max(0, (store[ownerId].weeklyServices || 0) - 1);
          store[ownerId].weighted.services = +(store[ownerId].weeklyServices / fairnessWeight(person,'service')).toFixed(2);
        }
      }

      const fullTimeIcuIds = state.physicians
        .filter(p => p.id !== 'BB' && p.id !== 'DC' && canDoService(p, 'ICU'))
        .map(p => p.id);
      const avgFullTimeIcu = fullTimeIcuIds.length
        ? fullTimeIcuIds.reduce((sum, id) => sum + countService(id, 'ICU'), 0) / fullTimeIcuIds.length
        : 0;
      const target = Math.max(1, Math.round(avgFullTimeIcu * 0.8));
      let current = countService('BB', 'ICU');
      if(current >= target) return;

      const candidates = weeks.filter(week => {
        if(week.locked) return false;
        if((week.pinnedServices || {}).ICU || (week.pinnedServices || {}).Resp) return false;
        if(week.services.Resp !== 'BB' || week.services.ICU === 'BB' || getLocumById(state,week.services.ICU)) return false;
        if(!availability.BB?.[week.weekStart]?.serviceAvailable) return false;
        if(availability.BB?.[week.weekStart]?.noIcuWeek) return false;
        const assigned = peopleAssignedThisWeek(week);
        const bbOtherService = assigned.BB;
        if(bbOtherService && !['Resp','ICU'].includes(bbOtherService)) return false;
        return true;
      }).sort((a,b) => {
        const aAlreadyResp = (a.services || {}).Resp === 'BB' ? 0 : 1;
        const bAlreadyResp = (b.services || {}).Resp === 'BB' ? 0 : 1;
        if(aAlreadyResp !== bAlreadyResp) return aAlreadyResp - bAlreadyResp;
          // Pair Resp with ICU first where releasing a cardiologist can close a gap.
          const needsRelief = w => ['CAR2','CAR1','GIM'].some(k=>!w.services[k] &&
            !w.pinnedServices?.[k] && canDoService(physicianMap(state)[w.services.ICU],k) &&
            !isBlockedForServiceRequest(availability,w.services.ICU,w.weekStart,k));
          const relief = Number(needsRelief(b))-Number(needsRelief(a));
          if(relief) return relief;
        const aOldIcu = (a.services || {}).ICU || '';
        const bOldIcu = (b.services || {}).ICU || '';
        const aOldCount = aOldIcu && store[aOldIcu] ? (store[aOldIcu].serviceCounts?.ICU || 0) : 0;
        const bOldCount = bOldIcu && store[bOldIcu] ? (store[bOldIcu].serviceCounts?.ICU || 0) : 0;
        return bOldCount - aOldCount || a.weekStart.localeCompare(b.weekStart);
      });

      for(const week of candidates){
        if(current >= target) break;
        const oldResp = (week.services || {}).Resp || '';
        const oldIcu = (week.services || {}).ICU || '';
        if(oldResp && oldResp !== 'BB') decrementService(oldResp, 'Resp');
        if(oldIcu && oldIcu !== 'BB') decrementService(oldIcu, 'ICU');
        week.services.Resp = 'BB';
        week.services.ICU = 'BB';
        if(oldResp !== 'BB') addAssignmentChargeSimple(store, state, 'BB', 'service', 'Resp');
        addAssignmentChargeSimple(store, state, 'BB', 'service', 'ICU');
        current = countService('BB', 'ICU');
      }
    })();

    // Once ICU pairings settle, fill required slots before optional clinics.
    // Try an idle qualified physician, then a single safe reassignment.
    for(const week of weeks){
      if(week.locked) continue;
      const eligible = (id,slot) => {
        const person = state.physicians.find(p=>p.id === id);
        return person && canDoService(person,slot) && !(slot === 'ICU' && id === 'BB') &&
          availability[id][week.weekStart].serviceAvailable &&
          !isBlockedForServiceRequest(availability,id,week.weekStart,slot);
      };
      for(const slot of REQUIRED_SERVICES){
        if(week.services[slot] || week.pinnedServices?.[slot]) continue;
        const assigned = peopleAssignedThisWeek(week);
        const free = state.physicians.filter(p=>!assigned[p.id])
          .sort((a,b)=>overallWeeklyBurden(store,a.id)-overallWeeklyBurden(store,b.id));
        const direct = free.find(p=>eligible(p.id,slot));
        if(direct){
          week.services[slot] = direct.id;
          addAssignmentChargeSimple(store,state,direct.id,'service',slot);
          continue;
        }
        if(!['CAR1','CAR2','GIM'].includes(slot)) continue;
        for(const from of ['CAR1','CAR2','GIM']){
          const id = week.services[from];
          if(!id || week.pinnedServices?.[from] || !eligible(id,slot)) continue;
          const replacement = free.find(p=>eligible(p.id,from));
          if(!replacement) continue;
          week.services[slot] = id;
          week.services[from] = replacement.id;
          addAssignmentChargeSimple(store,state,replacement.id,'service',from);
          break;
        }
      }
    }

    OPTIONAL_OP_SERVICES.forEach(service => {
      weeks.forEach((week, idx) => {
        if(week.locked || week.services[service] || week.pinnedServices?.[service]) return;
        const assigned = peopleAssignedThisWeek(week);
        const candidates = state.physicians.filter(p => {
          if(!canDoService(p, service)) return false;
          if(assigned[p.id]) return false;
          if(!availability[p.id][week.weekStart].serviceAvailable) return false;
          return true;
        }).sort((a,b) => {
          const aOverall = overallWeeklyBurden(store, a.id) + serviceRecentPenalty(weeks, week.weekStart, a.id, service) + opPriorityPenalty(service);
          const bOverall = overallWeeklyBurden(store, b.id) + serviceRecentPenalty(weeks, week.weekStart, b.id, service) + opPriorityPenalty(service);
          if(aOverall !== bOverall) return aOverall - bOverall;
          return a.id.localeCompare(b.id);
        });
        if(candidates[0]){
          week.services[service] = candidates[0].id;
          addAssignmentChargeSimple(store, state, candidates[0].id, 'service', service);
        } else {
          week.services[service] = '';
        }
      });
    });

    const echoOrder = ['CL','DK','DC'];
    const echoCounts = Object.fromEntries(echoOrder.map(id => [id, 0]));
    function echoLoadScore(personId){
      const p = physicianMap(state)[personId];
      return (echoCounts[personId] || 0) / fairnessWeight(p, 'echo');
    }
    function tryMakeEchoEligible(week, person){
      if(!person || !person.echoEligible) return false;
      if(!availability[person.id]?.[week.weekStart]?.serviceAvailable) return false;
      if(getPrimaryServiceForPerson(week, person.id)) return ECHO_ALLOWED.includes(getPrimaryServiceForPerson(week, person.id));
      const assigned = peopleAssignedThisWeek(week);
      if(assigned[person.id]) return false;
      const openOp = ['OP3','OP2','OP1'].find(s => !week.services[s] && canDoService(person, s));
      if(openOp){
        week.services[openOp] = person.id;
        addAssignmentChargeSimple(store, state, person.id, 'service', openOp);
        return true;
      }
      return false;
    }

    enforceHardNoGimNoIcuBlocks(state, weeks, availability);

    weeks.forEach((week, idx) => {
      if(week.locked || week.pinnedServices?.Echo) return;
      const preferred = echoOrder[idx % echoOrder.length];
      const lowestEchoId = echoOrder.slice().sort((a,b) => {
        const diff = echoLoadScore(a) - echoLoadScore(b);
        if(diff !== 0) return diff;
        return echoOrder.indexOf(a) - echoOrder.indexOf(b);
      })[0];
      const preferredPerson = physicianMap(state)[lowestEchoId || preferred];
      tryMakeEchoEligible(week, preferredPerson);

      const echoCandidates = state.physicians.filter(p => p.echoEligible && availability[p.id][week.weekStart].serviceAvailable && ECHO_ALLOWED.includes(getPrimaryServiceForPerson(week,p.id)))
        .sort((a,b) => {
          const as = echoLoadScore(a.id);
          const bs = echoLoadScore(b.id);
          if(as !== bs) return as - bs;
          const ap = echoOrder.indexOf(a.id); const bp = echoOrder.indexOf(b.id);
          if(ap !== bp) return (ap === -1 ? 99 : ap) - (bp === -1 ? 99 : bp);
          return a.id.localeCompare(b.id);
        });
      if(echoCandidates.length){
        week.services.Echo = echoCandidates[0].id;
        if(echoCounts[week.services.Echo] != null) echoCounts[week.services.Echo] += 1;
      } else {
        week.services.Echo = '';
      }
    });
  }

  function getPrimaryServiceForPerson(week, personId){
    return MAJOR_SERVICES.find(s => week.services[s] === personId) || '';
  }

  // Date-based adjacency also works for a draft before or after a published range.
  function serviceBoundaries(state, weeks){
    const byMonday = new Map();
    const weekendCalls = new Map();
    const record = (date,id) => {
      if(!id || !date) return;
      if(!weekendCalls.has(date)) weekendCalls.set(date,new Set());
      weekendCalls.get(date).add(id);
    };
    const archives = state.publishedArchives || [];
    const sources = archives.length ? archives : [{weeks:state.publishedWeeks,nightAssignments:state.publishedNightManual}];
    const draftDates = new Set(weeks.map(w=>w.weekStart));
    for(const archive of sources){
      for(const w of archive.weeks || []) byMonday.set(w.weekStart,w);
      for(const n of archive.nightAssignments || []){
        if(n.weekend && !draftDates.has(n.weekStart)) record(n.date,n.owner);
      }
    }
    for(const w of weeks) byMonday.set(w.weekStart,w);
    for(const w of byMonday.values()){
      record(w.weekendStart,w.weekendOwner);
      record(w.weekendEnd,w.weekendOwner);
    }
    const shift = (date,n)=>iso(addDays(parseDate(date),n));
    return {
      afterCall(w,id){
        return !!id && [1,2].some(n=>weekendCalls.get(shift(w.weekStart,-n))?.has(id));
      },
      next(w){ return byMonday.get(shift(w.weekStart,7)); },
      beforeService(w,id){
        const next = this.next(w);
        return !!id && !!next && ['ICU','GIM'].some(k=>next.services?.[k]===id);
      }
    };
  }

  function weekendPreferenceScore(week,id){
    return [week.services.ICU,week.services.GIM].includes(id) ? -1 : 0;
  }

  function assignWeekendOwners(state, weeks, availability){
    // Count each earlier published weekend once, even when generating short drafts.
    const history = new Map();
    for(const archive of state.publishedArchives || []){
      for(const w of archive.weeks || []){
        if((w.weekendStart < weeks[0]?.weekStart || w.weekendStart > weeks.at(-1)?.weekendEnd) && w.weekendOwner)
          history.set(w.weekendStart, w.weekendOwner);
      }
    }
    const store = initFairnessStore(state);
    for(const [date,id] of history) if(date < weeks[0]?.weekStart) addAssignmentChargeSimple(store,state,id,'weekend');
    const reserved = new Map();
    for(const archive of state.publishedArchives || []){
      for(const n of archive.nightAssignments || []){
        if(n.owner && n.date > weeks.at(-1)?.weekendEnd) reserved.set(n.date,n.owner);
      }
    }
    for(const n of state.draftNightManual || []){
      if(n.owner && weeks.some(w => w.locked && w.weekStart === n.weekStart)) reserved.set(n.date,n.owner);
    }
    for(const w of weeks) if(w.weekendOwner) addAssignmentChargeSimple(store,state,w.weekendOwner,'weekend');
    const boundary = serviceBoundaries(state,weeks);
    for(const w of weeks){
      for(const person of getAllPeople(state)){
        if(boundary.beforeService(w,person.id)) availability[person.id][w.weekStart].weekendAvailable = false;
      }
    }
    seedLocumWeekends(state, weeks, availability, store);
    const allowed = (person,w) => person?.weekendEligible &&
      availability[person.id][w.weekStart].weekendAvailable &&
      ![-2,-1,2,3].some(offset => reserved.get(iso(addDays(parseDate(w.weekendStart),offset))) === person.id);
    weeks.forEach((week, idx) => {
      if(week.locked) return;
      if(week.weekendOwner || week.pinnedServices?.Weekend) return;
      const month = monthKey(week.weekendStart);
      const monthCounts = Object.fromEntries(state.physicians.map(p => [p.id, 0]));
      for(const [date,id] of history){
        if(monthKey(date) === month && id in monthCounts) monthCounts[id]++;
      }
      weeks.filter(other => other !== week).forEach(prev => { if(prev.weekendOwner && state.physicians.some(p => p.id===prev.weekendOwner)) monthCounts[prev.weekendOwner] = (monthCounts[prev.weekendOwner]||0)+ (monthKey(prev.weekendStart)===month?1:0); });
      const candidates = state.physicians.filter(p => allowed(p,week) && !monthCounts[p.id])
        .sort((a,b) => {
          // Prefer ICU/GIM only among equally loaded eligible physicians.
          const projected = p => currentScore(store,p.id,'weekend') + 0.5/fairnessWeight(p,'weekend');
          const load = projected(a) - projected(b);
          if(load) return load;
          const preference = weekendPreferenceScore(week,a.id) - weekendPreferenceScore(week,b.id);
          if(preference) return preference;
          return a.id.localeCompare(b.id);
        });
      if(candidates[0]){
        week.weekendOwner = candidates[0].id;
        addAssignmentChargeSimple(store, state, candidates[0].id, 'weekend');
      } else {
        // Reassign one flexible weekend in the same month before reporting a gap.
        for(const prev of weeks.slice(0,idx).reverse()){
          if(prev.locked || prev.pinnedServices?.Weekend || monthKey(prev.weekendStart)!==month) continue;
          const incumbent = state.physicians.find(p=>p.id===prev.weekendOwner);
          if(!allowed(incumbent,week) || monthCounts[incumbent.id]!==1) continue;
          const relief = state.physicians.filter(p=>!monthCounts[p.id] && allowed(p,prev))
            .sort((a,b)=>currentScore(store,a.id,'weekend')-currentScore(store,b.id,'weekend'))[0];
          if(!relief) continue;
          week.weekendOwner = incumbent.id;
          prev.weekendOwner = relief.id;
          addAssignmentChargeSimple(store,state,relief.id,'weekend');
          break;
        }
      }
    });
  }

  function nightAssignmentsMap(nights){ return Object.fromEntries((nights||[]).map(n => [n.date, n.owner])); }
  function isLocumId(state, personId){ return (state.locums || []).some(l => l.id === personId); }
  function isPhysicianId(state, personId){ return (state.physicians || []).some(p => p.id === personId); }
  function isBFAllowedWeekdayNight(week, personId){
    // BF weekday night call only on weeks where BF is assigned to Nephro. Weekend/locum rules are separate.
    return personId !== 'BF' || ((week && week.services && week.services.Nephro) === 'BF');
  }
  function daysBetween(dateA, dateB){
    return Math.round((parseDate(dateA) - parseDate(dateB)) / 86400000);
  }
  function callSpacingPenalty(state, map, personId, dateStr, week, dayIndex, weeks, idx){
    if(isLocumId(state, personId) || !isPhysicianId(state, personId)) return 0;
    let penalty = 0;
    Object.entries(map || {}).forEach(([assignedDate, owner]) => {
      if(owner !== personId) return;
      if(isLocumId(state, owner)) return;
      const gap = Math.abs(daysBetween(dateStr, assignedDate));
      if(gap === 1) penalty += 10000;       // back-to-back call
      else if(gap === 2) penalty += 6500;   // 48-hour / Monday-Wednesday style spacing
    });

    const prevWeekendOwner = idx > 0 ? weeks[idx-1].weekendOwner : '';
    if(prevWeekendOwner === personId && isPhysicianId(state, prevWeekendOwner) && dayIndex <= 1) penalty += 9000; // Mon/Tue after physician weekend
    if(week.weekendOwner === personId && isPhysicianId(state, week.weekendOwner) && dayIndex >= 3) penalty += 9000; // Thu/Fri before physician weekend
    return penalty;
  }

  function violatesHardPhysicianCallSpacing(state, map, personId, dateStr, week, dayIndex, weeks, idx){
    // Justin rule: for regular physicians only, do not place call within 48 hours of another call.
    // Locum-selected dates are not constrained by this rule.
    if(isLocumId(state, personId) || !isPhysicianId(state, personId)) return false;

    for(const [assignedDate, owner] of Object.entries(map || {})){
      if(owner !== personId) continue;
      if(isLocumId(state, owner)) continue;
      const gap = Math.abs(daysBetween(dateStr, assignedDate));
      if(gap <= 2) return true;
    }

    const prevWeekendOwner = idx > 0 ? weeks[idx-1].weekendOwner : '';
    if(prevWeekendOwner === personId && isPhysicianId(state, prevWeekendOwner) && dayIndex <= 1) return true;
    if(week.weekendOwner === personId && isPhysicianId(state, week.weekendOwner) && dayIndex >= 3) return true;
    return false;
  }

  function assignWeekdayNights(state, weeks, availability){
    const store = initFairnessStore(state);
    const out = [];
    const map = {};
    const perMonth = {};
    const perWeek = {};
    // Seed the allocator only. Draft summaries still count this draft alone.
    const first = weeks[0]?.weekStart;
    const history = new Map();
    for(const archive of state.publishedArchives || []){
      for(const n of archive.nightAssignments || []){
        if(n.owner && (n.date < first || n.date > weeks.at(-1)?.weekendEnd)) history.set(n.date,n);
      }
    }
    for(const n of history.values()){
      const boundary = n.date < first ? first : weeks.at(-1)?.weekendEnd;
      if(Math.abs(daysBetween(boundary,n.date)) <= 2) map[n.date] = n.owner;
      if(n.weekend) continue;
      const key = n.owner + ':' + monthKey(n.date);
      perMonth[key] = (perMonth[key] || 0) + 1;
      if(n.date < first) addAssignmentChargeSimple(store,state,n.owner,'night');
    }
    for(const w of weeks.filter(w => w.locked)){
      for(const n of state.draftNightManual.filter(n => n.date >= w.weekStart && n.date <= w.weekendEnd)){
        out.push({...n});
        map[n.date] = n.owner;
        if(n.owner && !n.weekend){
          const key = n.owner + ':' + monthKey(n.date);
          perMonth[key] = (perMonth[key] || 0) + 1;
          addAssignmentChargeSimple(store,state,n.owner,'night');
        }
      }
    }
    seedLocumNightCalls(state, weeks, availability, store, out, map, perMonth, perWeek);

    weeks.forEach((week, idx) => {
      if(week.locked) return;
      const mon = parseDate(week.weekStart);
      for(let i=0;i<5;i++){
        const date = iso(addDays(mon,i));
        const month = monthKey(date);
        if(map[date]) continue;

        const eligibleNight = (p,date) => {
          if(!p.nightEligible) return false;
          if(!availability[p.id][week.weekStart].nightAvailable) return false;
          if(hasRequest(state,p.id,'no_call',date,date) || hasRequest(state,p.id,'no_night_call',date,date) || hasVacation(state,p.id,date,date)) return false;
          if((perMonth[`${p.id}:${month}`]||0) >= 4) return false;
          if((perWeek[`${p.id}:${week.weekStart}`]||0) >= 2) return false;
          if(week.weekendOwner === p.id && (perWeek[`${p.id}:${week.weekStart}`]||0) >= 1) return false;
          if(!isBFAllowedWeekdayNight(week, p.id)) return false;
          return true;
        };
        const baseCandidates = state.physicians.filter(p=>eligibleNight(p,date));

        const candidates = baseCandidates
          .filter(p => !violatesHardPhysicianCallSpacing(state, map, p.id, date, week, i, weeks, idx))
          .sort((a,b) => {
            const as = currentScore(store, a.id, 'night') + callSpacingPenalty(state, map, a.id, date, week, i, weeks, idx);
            const bs = currentScore(store, b.id, 'night') + callSpacingPenalty(state, map, b.id, date, week, i, weeks, idx);
            if(as !== bs) return as - bs;
            return a.id.localeCompare(b.id);
          });

        let chosen = candidates[0];
        // If weekend spacing leaves no one, try moving a flexible call within
        // this week and month. Only the relief physician gains a call.
        if(!chosen){
          for(const prior of out.slice().reverse()){
            if(prior.weekStart!==week.weekStart || prior.weekend || !prior.owner ||
              prior.date>=date || monthKey(prior.date)!==month) continue;
            const incumbent = state.physicians.find(p=>p.id===prior.owner);
            if(!incumbent) continue;
            const mk = prior.owner+':'+month, wk = prior.owner+':'+week.weekStart;
            delete map[prior.date];
            perMonth[mk]--; perWeek[wk]--;
            const relief = eligibleNight(incumbent,date) &&
              !violatesHardPhysicianCallSpacing(state,map,incumbent.id,date,week,i,weeks,idx) &&
              state.physicians.filter(p=>p.id!==incumbent.id && eligibleNight(p,prior.date) &&
                !violatesHardPhysicianCallSpacing(state,map,p.id,prior.date,week,daysBetween(prior.date,week.weekStart),weeks,idx))
              .sort((a,b)=>currentScore(store,a.id,'night')-currentScore(store,b.id,'night'))[0];
            if(relief){
              prior.owner = relief.id;
              perMonth[relief.id+':'+month] = (perMonth[relief.id+':'+month]||0)+1;
              perWeek[relief.id+':'+week.weekStart] = (perWeek[relief.id+':'+week.weekStart]||0)+1;
              addAssignmentChargeSimple(store,state,relief.id,'night');
              chosen = incumbent;
            }else{
              perMonth[mk]++; perWeek[wk]++;
            }
            map[prior.date] = prior.owner;
            if(chosen) break;
          }
        }
        out.push({ date, owner: chosen ? chosen.id : '', weekend:false, weekStart:week.weekStart });
        if(chosen){
          map[date] = chosen.id;
          perMonth[`${chosen.id}:${month}`] = (perMonth[`${chosen.id}:${month}`]||0)+1;
          perWeek[`${chosen.id}:${week.weekStart}`] = (perWeek[`${chosen.id}:${week.weekStart}`]||0)+1;
          if(candidates.length) addAssignmentChargeSimple(store, state, chosen.id, 'night');
        }
      }
      out.push({ date: week.weekendStart, owner: week.weekendOwner || '', weekend:true, weekStart:week.weekStart });
      out.push({ date: week.weekendEnd, owner: week.weekendOwner || '', weekend:true, weekStart:week.weekStart });
      if(week.weekendOwner){ map[week.weekendStart] = week.weekendOwner; map[week.weekendEnd] = week.weekendOwner; }
    });
    return out.sort((a,b)=>a.date.localeCompare(b.date));
  }

  function generatedOverrideRecord(kind, context, fromOwner, toOwner){
    return {
      id:`ovr-${Date.now()}-${Math.random().toString(36).slice(2,8)}`,
      kind,
      context,
      fromOwner,
      toOwner,
      timestamp:new Date().toISOString()
    };
  }



  function explainUnfilledRequiredService(state, weeks, week, service, availability){
    const assigned = peopleAssignedThisWeek(week);
    return (state.physicians || []).map(p => {
      const reasons = [];
      if(!canDoService(p, service)) reasons.push('not eligible for ' + service);
      if(assigned[p.id]) reasons.push('already assigned ' + assigned[p.id]);
      const av = availability?.[p.id]?.[week.weekStart];
      if(!av || av.serviceAvailable === false){
        if(hasVacation(state, p.id, week.weekStart, week.weekendEnd)) reasons.push('away/vacation that week');
        else reasons.push('not service-available that week');
      }
      if(service === 'ICU' && av?.noIcuWeek) reasons.push('requested no ICU only');
      if(service === 'GIM' && av?.noGimWeek) reasons.push('requested no GIM only');
      if(service === 'Resp' && av && !av.respRequested && p.id === 'BB') reasons.push('BB Resp not specifically requested this week');
      if(!reasons.length) reasons.push('eligible and available — unfilled may indicate assignment logic gap');
      return p.id + ': ' + reasons.join(', ');
    }).join(' | ');
  }

  function validateSchedule(state, weeks, nights){
    const map = personMap(state);
    const availability = buildAvailability(state, weeks || []);
    const issues = [];
    const nightMap = nightAssignmentsMap(nights);
    const boundary = serviceBoundaries(state,weeks);
    const reported = new Set();
    function checkMonday(w,id){
      if(!w || !id) return;
      for(const k of ['ICU','GIM']){
        const key = w.weekStart + k;
        if(w.services?.[k] !== id || reported.has(key)) continue;
        reported.add(key);
        issues.push({level:'error',code:'post-weekend-service',weekStart:w.weekStart,
          message:id+' cannot start '+k+' on '+w.weekStart+' immediately after weekend call. Change the weekend or service assignment.'});
      }
    }
    for(const w of weeks){
      for(const k of ['ICU','GIM']){
        const id = w.services[k];
        if(boundary.afterCall(w,id)) checkMonday(w,id);
      }
      checkMonday(boundary.next(w),w.weekendOwner);
      for(const l of state.locums || []){
        if(boundary.afterCall(w,l.id) && l.weeklyCoverage?.some(entry=>entry.weekStart===w.weekStart &&
            entry.services?.some(k=>['ICU','GIM'].includes(k) && w.services[k]!==l.id)))
          issues.push({level:'warning',code:'locum-service-reassigned',weekStart:w.weekStart,
            message:l.id+' skipped for ICU or GIM on '+w.weekStart+' after weekend call. Review service coverage.'});
        if(l.weekendDates?.includes(w.weekendStart) && w.weekendOwner!==l.id && boundary.beforeService(w,l.id))
          issues.push({level:'warning',code:'locum-weekend-reassigned',weekStart:w.weekStart,
            message:l.id+' skipped for '+w.weekendStart+' because ICU or GIM follows. Review weekend coverage.'});
      }
    }
    const weekdayMonthCounts = {};
    const weekendMonthCounts = {};
    const weekdayWeekCounts = {};
    // Include earlier archive dates for boundary checks without duplicating draft totals.
    const past = new Map();
    for(const archive of state.publishedArchives || []){
      for(const n of archive.nightAssignments || []){
        if(n.owner && (n.date < weeks[0]?.weekStart || n.date > weeks.at(-1)?.weekendEnd)) past.set(n.date,n);
      }
    }
    for(const n of past.values()){
      nightMap[n.date] = n.owner;
      if(![monthKey(weeks[0].weekStart),monthKey(weeks.at(-1).weekendEnd)].includes(monthKey(n.date))) continue;
      if(n.weekend && parseDate(n.date).getDay() !== 6) continue;
      const counts = n.weekend ? weekendMonthCounts : weekdayMonthCounts;
      const key = n.owner + ':' + monthKey(n.date);
      counts[key] = (counts[key]||0)+1;
    }

    weeks.forEach(week => {
      const assignedPeople = {};
      MAJOR_SERVICES.forEach(service => {
        const owner = week.services[service];
        if(!owner){
          if(!OPTIONAL_OP_SERVICES.includes(service)){
            const details = explainUnfilledRequiredService(state, weeks, week, service, availability);
            issues.push({ level:'warning', code:'service-unfilled-debug', message:`${service} unfilled for ${week.weekStart}. Rule audit: ${details}`, weekStart:week.weekStart });
          }
          return;
        }
        if(hasVacation(state,owner,week.weekStart,week.weekEnd))
          issues.push({level:'error',code:'service-away',message:owner+' is away during '+week.weekStart,weekStart:week.weekStart});
        if(isBlockedForServiceRequest(availability, owner, week.weekStart, service))
          issues.push({level:'error',code:'service-block',message:`${owner} requested no ${service} for ${week.weekStart}`,weekStart:week.weekStart});
        const eligible = map[owner]?.type === 'locum'
          ? (map[owner].weeklyCoverage || []).some(c => c.weekStart === week.weekStart && c.services?.includes(service))
          : canDoService(map[owner], service);
        if(!eligible) issues.push({ level:'error', code:'service-eligibility', message:`${owner} not eligible for ${service}`, weekStart:week.weekStart });
        if(assignedPeople[owner] && !(owner === 'BB' && service === 'Resp' && assignedPeople[owner] === 'ICU')) issues.push({ level:'error', code:'double-major-service', message:`${owner} has multiple major services`, weekStart:week.weekStart });
        assignedPeople[owner] = service;
      });
      if(week.services.ICU === 'BB' && week.services.Resp !== 'BB')
        issues.push({level:'error',code:'bb-icu-pair',message:'BB ICU requires Resp for '+week.weekStart,weekStart:week.weekStart});
      if(!week.services.Echo) issues.push({ level:'warning', code:'echo-unfilled', message:'Echo unfilled', weekStart:week.weekStart });
      else {
        if(!canDoService(map[week.services.Echo],'Echo')) issues.push({level:'error',code:'echo-eligibility',message:'Ineligible Echo assignment on '+week.weekStart,weekStart:week.weekStart});
        const base = getPrimaryServiceForPerson(week, week.services.Echo);
        if(!ECHO_ALLOWED.includes(base)) issues.push({ level:'error', code:'illegal-echo-pairing', message:`Echo paired illegally with ${base || 'none'}`, weekStart:week.weekStart });
      }
      if(!week.weekendOwner) issues.push({ level:'warning', code:'weekend-unfilled', message:'Weekend owner unfilled', weekStart:week.weekStart });
      const sat = nights.find(n => n.date === week.weekendStart);
      const sun = nights.find(n => n.date === week.weekendEnd);
      if(!sat?.weekend || !sun?.weekend || [sat,sun].some(n => (n.owner || '') !== (week.weekendOwner || ''))) issues.push({ level:'error', code:'weekend-split', message:'Weekend owner or night records inconsistent for ' + week.weekendStart, weekStart:week.weekStart });
      if(week.weekendOwner){
        if(map[week.weekendOwner]?.type === 'physician' && [1,2].some(delta => nightMap[iso(addDays(parseDate(week.weekendEnd),delta))] === week.weekendOwner && week === weeks.at(-1)))
          issues.push({level:'error',code:'call-spacing',message:(week.locked?'Locked ':week.pinnedServices?.Weekend?'Pinned ':'')+'weekend for '+week.weekendOwner+' conflicts with published call after '+week.weekendEnd,weekStart:week.weekStart});
        if(!boundary.beforeService(week,week.weekendOwner) && !getEligibleOwnersForWeek(state,week,'Weekend',weeks).some(p => p.id === week.weekendOwner))
          issues.push({level:'error',code:'weekend-eligibility',message:`${week.weekendOwner} unavailable for ${week.weekendStart}`,weekStart:week.weekStart});
        const mk = `${week.weekendOwner}:${monthKey(week.weekendStart)}`;
        weekendMonthCounts[mk] = (weekendMonthCounts[mk]||0)+1;
      }
    });

    for(const week of weeks){
      for(let i=0;i<5;i++){
        const date = iso(addDays(parseDate(week.weekStart),i));
        if(!(date in nightMap)) issues.push({level:'error',code:'missing-night',message:'Missing call record on '+date,date});
      }
    }
    const expected = new Map();
    for(const week of weeks) for(let day=0;day<7;day++)
      expected.set(iso(addDays(parseDate(week.weekStart),day)),{weekStart:week.weekStart,weekend:day>=5});
    const seenDates = new Set();
    for(const n of nights){
      const slot = expected.get(n.date);
      if(!slot || slot.weekStart !== n.weekStart || slot.weekend !== !!n.weekend)
        issues.push({level:'error',code:'invalid-night',message:'Check call date and week for '+n.date,date:n.date});
      if(seenDates.has(n.date)) issues.push({ level:'error',code:'duplicate-night',message:'Duplicate call on '+n.date,date:n.date });
      seenDates.add(n.date);
    }
    nights.filter(n => !n.weekend).forEach(n => {
      if(!n.owner){ issues.push({ level:'warning', code:'night-unfilled', message:`Night call unfilled on ${n.date}`, date:n.date }); return; }
      if(map[n.owner]?.type === 'locum' && !map[n.owner].callDates?.includes(n.date))
        issues.push({level:'error',code:'locum-night',message:'Locum has not selected '+n.date,date:n.date});
      if(map[n.owner]?.type !== 'locum' && !canDoService(map[n.owner], 'Night')) issues.push({ level:'error', code:'night-eligibility', message:`${n.owner} not eligible for night call`, date:n.date });
      if(hasVacation(state,n.owner,n.date,n.date) || ['no_call','no_night_call'].some(type => hasRequest(state,n.owner,type,n.date,n.date)))
        issues.push({level:'error',code:'night-unavailable',message:n.owner+' unavailable on '+n.date,date:n.date});
      const nightWeek = weeks.find(w => w.weekStart === n.weekStart);
      if(n.owner === 'BF' && !isBFAllowedWeekdayNight(nightWeek, n.owner)) issues.push({ level:'error', code:'bf-nephro-night-rule', message:'BF assigned weekday night call outside a BF Nephro week', date:n.date });
      const prev = iso(addDays(parseDate(n.date), -1));
      if(map[n.owner]?.type === 'physician'){
        const other = [-1, -2, 1, 2].map(delta => iso(addDays(parseDate(n.date), delta)))
          .find(date => nightMap[date] === n.owner && (date < n.date || weeks.some(w => w.weekendStart === date)));
        if(other) issues.push({ level:'error', code:other === prev ? 'back-to-back-night-calls' : 'call-spacing',
          message:`${n.owner} has calls within two days on ${other} and ${n.date}`, date:n.date });
      }
      const mk = `${n.owner}:${monthKey(n.date)}`;
      const wk = `${n.owner}:${n.weekStart}`;
      weekdayMonthCounts[mk] = (weekdayMonthCounts[mk]||0)+1;
      weekdayWeekCounts[wk] = (weekdayWeekCounts[wk]||0)+1;
    });

    Object.entries(weekdayMonthCounts).forEach(([k,v]) => { if(v > 4) issues.push({ level:'error', code:'call-limits-exceeded', message:`${k} exceeds 4 weekday calls per month` }); });
    Object.entries(weekdayWeekCounts).forEach(([k,v]) => { if(v > 2) issues.push({ level:'error', code:'call-limits-exceeded', message:`${k} exceeds 2 weekday calls per week` }); });
    Object.entries(weekendMonthCounts).forEach(([k,v]) => { if(v > 1) issues.push({ level:'error', code:'weekend-limits-exceeded', message:`${k} exceeds 1 weekend per month` }); });
    return issues;
  }

  function generateSchedule(state, startDate, endDate){
    const weeks = getWeeks(startDate, endDate);
    const availability = buildAvailability(state, weeks);
    applyPinnedAssignments(state, weeks, availability);
    for(const [idx,week] of weeks.entries()){
      const prior = state.draftWeeks?.find(w => w.weekStart === week.weekStart);
      if(prior?.locked) weeks[idx] = JSON.parse(JSON.stringify(prior));
    }
    // Published, pinned and locked weekends are known before service allocation.
    const fixed = serviceBoundaries(state,weeks);
    for(const week of weeks){
      for(const person of getAllPeople(state)){
        if(fixed.afterCall(week,person.id)){
          const av = availability[person.id][week.weekStart];
          av.noIcuWeek = av.noGimWeek = true;
        }
      }
    }
    assignMajorServices(state, weeks, availability);
    assignWeekendOwners(state, weeks, availability);
    // A stale pin must never override an absolute service block.
    enforceHardNoGimNoIcuBlocks(state, weeks, availability);
    const nights = assignWeekdayNights(state, weeks, availability);
    const fairnessSummary = summarizeFairness(state, weeks, nights);
    const validation = validateSchedule(state, weeks, nights);
    return { weeks, nightAssignments:nights, fairnessSummary, validation };
  }

  function persistGeneratedDraft(startDate, endDate){
    const state = window.AppState.loadState();
    const result = generateSchedule(state, startDate, endDate);
    state.settings.scheduleStart = startDate;
    state.settings.scheduleEnd = endDate;
    state.draftWeeks = result.weeks;
    state.draftNightManual = result.nightAssignments;
    state.generatedSummary = { fairnessSummary: result.fairnessSummary, validation: result.validation };
    state.metadata.lastGeneratedAt = new Date().toISOString();
    window.AppState.saveState(state);
    return result;
  }

  function recomputeDraftSummary(state){
    const fairnessSummary = summarizeFairness(state, state.draftWeeks || [], state.draftNightManual || []);
    const validation = validateSchedule(state, state.draftWeeks || [], state.draftNightManual || []);
    return { fairnessSummary, validation };
  }

  function getEligibleOwnersForWeek(state, week, target, currentWeeks=state.draftWeeks || []){
    const boundary = serviceBoundaries(state,currentWeeks);
    const all = getAllPeople(state);
    if(target === 'Weekend'){
      return all.filter(person => {
        if(boundary.beforeService(week,person.id) || hasRequest(state,person.id,'no_call',week.weekendStart,week.weekendEnd)) return false;
        if(person.type === 'locum') return person.weekendDates?.includes(week.weekendStart);
        return person.weekendEligible && !hasVacation(state, person.id, week.weekStart, week.weekendEnd) && !hasRequest(state, person.id,'weekends_off', week.weekendStart, week.weekendEnd);
      });
    }
    if(target === 'Echo'){
      return all.filter(person => {
        if(person.type === 'locum') return false;
        if(!person.echoEligible) return false;
        const base = getPrimaryServiceForPerson(week, person.id);
        return ECHO_ALLOWED.includes(base);
      });
    }
    if(MAJOR_SERVICES.includes(target)){
      return all.filter(person => {
        if(['ICU','GIM'].includes(target) && boundary.afterCall(week,person.id)) return false;
        if(person.type === 'locum'){
          return (person.weeklyCoverage || []).some(entry => entry.weekStart === week.weekStart && (entry.services || []).includes(target));
        }
        return canDoService(person, target) && !hasVacation(state, person.id, week.weekStart, week.weekEnd);
      });
    }
    return [];
  }

  function getEligibleOwnersForNight(state, nightEntry){
    const weekend = state.draftWeeks.find(w => w.weekendStart === nightEntry.date || w.weekendEnd === nightEntry.date);
    if(weekend) return getEligibleOwnersForWeek(state, weekend, 'Weekend');
    const all = getAllPeople(state);
    return all.filter(person => {
      if(person.type === 'locum') return person.callDates?.includes(nightEntry.date);
      const nightWeek = (state.draftWeeks || []).find(w => w.weekStart === nightEntry.weekStart);
      if(!isBFAllowedWeekdayNight(nightWeek, person.id)) return false;
      return person.nightEligible && !hasRequest(state, person.id,'no_call',nightEntry.date,nightEntry.date) && !hasRequest(state, person.id,'no_night_call',nightEntry.date,nightEntry.date) && !hasVacation(state, person.id,nightEntry.date,nightEntry.date);
    });
  }

  // Both editors must save a single weekend block, including clears.
  function setWeekendOwner(state, week, ownerId){
    week.weekendOwner = ownerId;
    for(const date of [week.weekendStart, week.weekendEnd]){
      const rows = state.draftNightManual.filter(n => n.date === date);
      if(!rows.length){
        const row = { date };
        state.draftNightManual.push(row);
        rows.push(row);
      }
      for(const row of rows) Object.assign(row, { owner:ownerId, weekend:true, weekStart:week.weekStart });
    }
  }

  function applyWeekOverride(state, weekStart, target, ownerId){
    const week = state.draftWeeks.find(w => w.weekStart === weekStart);
    if(!week || week.locked) return state;
    const fromOwner = target === 'Weekend' ? week.weekendOwner : week.services[target];
    if(target === 'Weekend') setWeekendOwner(state, week, ownerId);
    else week.services[target] = ownerId;
    state.overrideLog.unshift(generatedOverrideRecord(target === 'Weekend' ? 'weekend' : 'service', `${weekStart}:${target}`, fromOwner, ownerId));
    state.generatedSummary = recomputeDraftSummary(state);
    window.AppState.saveState(state);
    return state;
  }

  function applyNightOverride(state, date, ownerId){
    const entry = state.draftNightManual.find(n => n.date === date);
    const week = state.draftWeeks.find(w => date >= w.weekStart && date <= w.weekendEnd);
    if(!week || week.locked) return state;
    const weekend = week.weekendStart === date || week.weekendEnd === date;
    const fromOwner = entry?.owner ?? (weekend ? week.weekendOwner : '');
    if(weekend) setWeekendOwner(state, week, ownerId);
    else if(entry) entry.owner = ownerId;
    else state.draftNightManual.push({ date, owner:ownerId, weekend:false, weekStart:week.weekStart });
    state.overrideLog.unshift(generatedOverrideRecord(weekend ? 'weekend-night' : 'night', date, fromOwner, ownerId));
    state.generatedSummary = recomputeDraftSummary(state);
    window.AppState.saveState(state);
    return state;
  }

  window.SchedulerEngine = {
    MAJOR_SERVICES,
    ROW_SERVICES,
    ECHO_ALLOWED,
    iso,
    parseDate,
    addDays,
    monthKey,
    daterange,
    getWeeks,
    canDoService,
    getPrimaryServiceForPerson,
    generateSchedule,
    persistGeneratedDraft,
    recomputeDraftSummary,
    summarizeFairness,
    validateSchedule,
    getEligibleOwnersForWeek,
    getEligibleOwnersForNight,
    applyWeekOverride,
    applyNightOverride
  };
})();
