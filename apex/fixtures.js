"use strict";
const jobs=()=>[
 {id:"verify",capability:"engineering.verify",input:{variant:"canonical",seed:42,cases:512}},
 {id:"mutant",capability:"engineering.verify",input:{variant:"omit-future-check",seed:42,cases:512}},
 {id:"packets",capability:"engineering.packet-summary",input:{frames:[{protocol:"TCP",capturedBytes:60,declaredBytes:60},{protocol:"UDP",capturedBytes:40,declaredBytes:80}]}},
 {id:"stress",capability:"finance.stress",input:{seed:42,paths:4096,initial:100000,periods:12,shockBps:1500,probabilityBps:500,downBps:200,upBps:300}},
 {id:"negotiation",capability:"finance.negotiation",input:{offers:[{id:"aggressive",outcomes:[-20,100]},{id:"balanced",outcomes:[10,30]}]}},
 {id:"layout",capability:"design.layout",input:{width:390,height:844,gap:12,minWidth:160,cards:["evidence","authority","risk","review"],foreground:"#e8d09a",background:"#15171b"}},
 {id:"entities",capability:"intelligence.resolve",input:{records:[{id:"a",organization:"synthetic-alpha",registration:"reg-1",source:"source-a",observedAt:1},{id:"b",organization:"synthetic-alpha",registration:"reg-1",source:"source-b",observedAt:2},{id:"c",organization:"synthetic-beta",registration:"reg-2",source:"source-a",observedAt:1},{id:"d",organization:"synthetic-gamma",registration:"reg-2",source:"source-b",observedAt:2}]}},
 {id:"redline",capability:"legal.redline",input:{playbook:[{clause:"notice",expected:"30-days"},{clause:"review",expected:"required"}],document:[{clause:"notice",value:"10-days"}]}},
 {id:"workflow",capability:"operations.plan",input:{tasks:[{id:"email",kind:"draft-email",deps:["review"]},{id:"review",kind:"review",deps:[]},{id:"crm",kind:"draft-crm",deps:["email"]}]}}
];
module.exports={jobs};
