"use strict";
switch(process.argv[2]){case"pass":process.exit(0);break;case"fail":process.exit(17);break;case"hang":for(;;){};default:process.exit(64)}
