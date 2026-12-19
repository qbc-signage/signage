/* Candidate transport. Activated only by trusted onboarding/deployment, not by a URL parameter. */
(function(root){
'use strict';
if(root.SignageTeamFormsBackendEnabled!==true)return;
const A=root.App;
function sameAccount(who){if(!who||A.getMe()?.email!==who)throw Error('The active login changed.');}
async function read(name,args,who){
 sameAccount(who);const value=await A.db.rpc(name,args);sameAccount(who);
 if(value.error||!value.data)throw value.error||Error('Team rules could not be verified.');
 return value.data;
}
root.TeamFormPolicySource={read:({phase,caseId,owner})=>read('signage_team_form_case',{p_phase:phase,p_case:caseId},owner)};
root.TeamFormSettingsSource={read:({scope,actor})=>read('signage_team_form_read',{p_scope:scope},actor)};
if(root.SignageTeamFormsCommitEnabled===true)root.TeamFormSettingsSource.publish=({scope,actor,revision,fingerprint,overrides,requestId})=>read('signage_team_form_publish',{p_scope:scope,p_expected:revision,p_fingerprint:fingerprint,p_overrides:overrides,p_request:requestId},actor);
})(window);
