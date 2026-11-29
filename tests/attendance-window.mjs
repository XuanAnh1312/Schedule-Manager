// Keep the active fixture inside the date where today's rules are effective, including 00:00–01:00.
export function attendanceWindow(now=Date.now()) {
 const localNow=new Date(now+7*3600000);
 const minutesToday=localNow.getUTCHours()*60+localNow.getUTCMinutes();
 return {from:new Date(localNow.getTime()-Math.min(60,minutesToday)*60000).toISOString(),to:new Date(localNow.getTime()+3600000).toISOString()};
}
