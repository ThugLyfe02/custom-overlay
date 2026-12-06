// Native geometry contract. No OS hooks, global input capture or window injection.
use std::io::{self, Read};
#[derive(Debug, PartialEq, Eq)]
struct Rect { x:i64, y:i64, w:i64, h:i64 }
fn place(v:&[i64])->Option<Rect>{
    if v.len()!=10 || v.iter().any(|x| !(-1_000_000..=1_000_000).contains(x)) {return None;}
    let (x,y,w,h,mx,my,mw,mh,dpi,margin)=(v[0],v[1],v[2],v[3],v[4],v[5],v[6],v[7],v[8],v[9]);
    if w<1||h<1||mw<1||mh<1||!(500..=4000).contains(&dpi)||!(0..=128).contains(&margin){return None;}
    let left=x.max(mx); let top=y.max(my); let right=(x+w).min(mx+mw); let bottom=(y+h).min(my+mh);
    let pad=(margin*dpi+999)/1000;
    let available_w=right-left-2*pad; let available_h=bottom-top-2*pad;
    if available_w<1||available_h<1{return None;}
    let width=((410*dpi+999)/1000).min(available_w);let height=((740*dpi+999)/1000).min(available_h);
    Some(Rect{x:right-pad-width,y:bottom-pad-height,w:width,h:height})
}
fn main(){
    let mut s=String::new();
    if io::stdin().take(257).read_to_string(&mut s).is_err()||s.len()>256 {std::process::exit(65);}
    let v:Result<Vec<i64>,_>=s.split_whitespace().map(str::parse::<i64>).collect();
    match v.ok().and_then(|v|place(&v)){
       Some(r)=>println!("{} {} {} {}",r.x,r.y,r.w,r.h),
       None=>std::process::exit(65)
    }
}
#[cfg(test)]
mod tests{
 use super::*;
 #[test] fn negative_monitor_and_clipping(){assert_eq!(place(&[-1000,50,900,700,-1920,0,1920,1080,1000,10]),Some(Rect{x:-520,y:60,w:410,h:680}));}
 #[test] fn disjoint_window(){assert_eq!(place(&[100,100,20,20,0,0,50,50,1000,0]),None);}
 #[test] fn invalid_geometry(){assert_eq!(place(&[0,0,100,100,0,0,100,100,0,0]),None);}
}
