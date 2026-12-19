// Steam financial reporting uses the Pacific calendar, including daylight saving.
const formatter=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'});
export const steamDay=(time:number)=>formatter.format(time);
