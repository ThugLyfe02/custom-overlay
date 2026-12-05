// Independent Linux qualification deadline watchdog; fixed trusted fixture commands only.
use std::{env,process::{self,Command,Stdio},thread,time::{Duration,Instant}};
use std::os::unix::process::CommandExt;
extern "C" { fn kill(pid: i32, sig: i32) -> i32; }
fn main() {
    let args: Vec<String> = env::args().collect();
    if args.len()!=3 { eprintln!("usage: watchdog pass|fail|hang|process|genesis deadline_ms"); process::exit(64); }
    let mode=args[1].as_str();
    let (script,extra)=match mode {
        "pass"|"fail"|"hang"=>("kernel/watchdog-fixture.js",Some(mode)),
        "process"=>("kernel/process-qualify.js",None),
        "genesis"=>("kernel/genesis.js",None),
        _=>{eprintln!("unsupported trusted qualification command");process::exit(64)}
    };
    let millis=match args[2].parse::<u64>() {Ok(n) if (25..=60000).contains(&n)=>n,_=>{eprintln!("invalid deadline");process::exit(64)}};
    let start=Instant::now();
    let mut cmd=Command::new("node");
    cmd.arg(script).stdin(Stdio::null()).stdout(Stdio::inherit()).stderr(Stdio::inherit()).process_group(0);
    if let Some(arg)=extra {cmd.arg(arg);}
    let mut child=match cmd.spawn(){Ok(c)=>c,Err(e)=>{eprintln!("spawn failure: {e}");process::exit(70)}};
    loop {
        match child.try_wait() {
            Ok(Some(status))=>{
                eprintln!("watchdog mode={mode} elapsed_ms={} result={}",start.elapsed().as_millis(),if status.success(){"completed"}else{"child_failed"});
                process::exit(if status.success(){0}else{70});
            }
            Ok(None)=>{},
            Err(e)=>{eprintln!("wait failure: {e}");let _=child.kill();let _=child.wait();process::exit(70)}
        }
        if start.elapsed()>=Duration::from_millis(millis) {
            // Child owns a dedicated process group. Kill only that group, including test descendants.
            let pgid=-(child.id() as i32);
            let rc=unsafe{kill(pgid,9)};
            if rc!=0 {let _=child.kill();}
            let waited=child.wait().is_ok();
            eprintln!("watchdog mode={mode} elapsed_ms={} result=deadline group_signal_ok={} reaped={}",start.elapsed().as_millis(),rc==0,waited);
            process::exit(if rc==0&&waited{124}else{70});
        }
        thread::sleep(Duration::from_millis(2));
    }
}
