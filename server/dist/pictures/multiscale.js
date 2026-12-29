import {createCanvas,loadImage} from '@napi-rs/canvas';

// Local normalized patches vote for a shared transform. Evidence is a review signal.
export async function multiscaleSimilarity(first,second) {
    const size=128, samples=6, patch=12, turns=24, scales=[.67,.8,1,1.25,1.5,2];
    async function raster(bytes) {
        const image=await loadImage(bytes), canvas=createCanvas(size,size), g=canvas.getContext('2d');
        g.fillStyle='white'; g.fillRect(0,0,size,size);
        const factor=Math.min(size/image.width,size/image.height);
        const w=image.width*factor,h=image.height*factor;
        g.drawImage(image,(size-w)/2,(size-h)/2,w,h);
        const {data}=g.getImageData(0,0,size,size);
        return Float32Array.from({length:size*size},(_,i)=>.299*data[4*i]+.587*data[4*i+1]+.114*data[4*i+2]);
    }
    const [a,b]=await Promise.all([raster(first),raster(second)]);
    function descriptor(p,cx,cy,width,turn=0,mirror=false) {
        const v=new Float32Array(samples*samples); let sum=0, energy=0;
        for(let j=0;j<samples;j++) for(let i=0;i<samples;i++) {
            let u=(i+.5)/samples-.5, w=(j+.5)/samples-.5;
            const angle=turn*2*Math.PI/turns, cos=Math.cos(angle),sin=Math.sin(angle);
            [u,w]=[cos*u+sin*w,-sin*u+cos*w];
            if(mirror) u=-u;
            const x=Math.max(0,Math.min(size-1,cx+u*width)), y=Math.max(0,Math.min(size-1,cy+w*width));
            const ix=Math.floor(x),iy=Math.floor(y),fx=x-ix,fy=y-iy;
            const x1=Math.min(ix+1,size-1),y1=Math.min(iy+1,size-1);
            const n=p;
            const value=(1-fy)*((1-fx)*n[iy*size+ix]+fx*n[iy*size+x1])+fy*((1-fx)*n[y1*size+ix]+fx*n[y1*size+x1]);
            v[j*samples+i]=value;sum+=value;energy+=value*value;
        }
        const mean=sum/v.length, norm=Math.sqrt(Math.max(0,energy-sum*mean));
        if(norm<12) return null;
        // Remove the best fitting intensity plane when measuring identifying detail.
        let horizontal=0,vertical=0,axisEnergy=0;
        for(let j=0;j<samples;j++) for(let i=0;i<samples;i++) {
            const x=i-(samples-1)/2,y=j-(samples-1)/2,value=v[j*samples+i]-mean;
            horizontal+=x*value; vertical+=y*value; axisEnergy+=x*x;
        }
        const detail=Math.sqrt(Math.max(0,norm*norm-(horizontal*horizontal+vertical*vertical)/axisEnergy));
        if(detail<8 || detail<norm*.25) return null;
        // Flat fields and smooth gradients carry too little identifying detail.
        let curvature=0;
        for(let j=1;j<samples-1;j++) for(let i=1;i<samples-1;i++) {
            const k=j*samples+i, lap=4*v[k]-v[k-1]-v[k+1]-v[k-samples]-v[k+samples];
            curvature+=lap*lap;
        }
        if(Math.sqrt(curvature)<norm*.35) return null;
        for(let i=0;i<v.length;i++) v[i]=(v[i]-mean)/norm;
        return v;
    }
    const sources=[];
    for(let y=8;y<=size-8;y+=20) for(let x=8;x<=size-8;x+=20) {
        const variants=[];
        for(let turn=0;turn<turns;turn++) for(const mirror of [false,true]) {
            const d=descriptor(a,x,y,patch,turn,mirror);
            variants.push(d);
        }
        if(variants[0]) sources.push({x,y,variants});
    }
    let best={matched_regions:0,max_correlation:0,suspicious:false}, maximum=0;
    for(const scale of scales) {
        const width=patch*scale, half=width/2, targets=[];
        for(let y=half;y<=size-half;y+=2) for(let x=half;x<=size-half;x+=2) {
            const d=descriptor(b,x,y,width);
            if(d) targets.push({x,y,d});
        }
        for(let orientation=0;orientation<turns*2;orientation++) {
            const votes=new Map();
            for(let index=0;index<sources.length;index++) {
                const src=sources[index],d=src.variants[orientation];
                if(!d) continue;
                let u=src.x-size/2,v=src.y-size/2;
                if(orientation%2) u=-u;
                const angle=Math.floor(orientation/2)*2*Math.PI/turns,cos=Math.cos(angle),sin=Math.sin(angle);
                [u,v]=[cos*u-sin*v,sin*u+cos*v];
                for(const target of targets) {
                    let dot=0;
                    for(let k=0;k<d.length;k++) dot+=d[k]*target.d[k];
                    maximum=Math.max(maximum,dot);
                    if(dot<.93) continue;
                    // Offset bins with two origins reduce boundary effects.
                    const dx=target.x-size/2-scale*u,dy=target.y-size/2-scale*v;
                    for(const shift of [0,6]) {
                        const key=shift+':'+Math.round((dx+shift)/12)+':'+Math.round((dy+shift)/12);
                        const group=votes.get(key)??new Map();
                        if(!group.has(index) || group.get(index)<dot) group.set(index,dot);
                        votes.set(key,group);
                        if(group.size>best.matched_regions) {
                            best={matched_regions:group.size,max_correlation:Math.round(dot*1000)/1000,
                                scale,rotation_degrees:Math.floor(orientation/2)*360/turns,mirrored:!!(orientation%2),
                                suspicious:group.size>=3};
                        }
                    }
                }
            }
        }
    }
    return {...best,eligible_regions:sources.length,max_patch_correlation:Math.round(Math.max(0,maximum)*1000)/1000};
}
