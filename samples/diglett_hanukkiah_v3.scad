// Diglett-inspired nine-head display, v3.
// Tweaked per feedback: tighter Diglett spacing and shallower soil wave.
// All dimensions in mm.
$fn = 48;
spacing = 23.2;           // tighter: heads visually crammed together
body_r = 12.2;
short_height = 40;
shamash_height = 53;
hole_d = 10;
hole_depth = 14;
head_start = 4;
flat_r = 6.3;
dome_h = 11;
base_r = 17;
base_end = 95;            // shorter rounded nose on the overall base
sections = 144;
arc_steps = 20;
ring_size = arc_steps + 5;

function section_x(i) = -112.0 + 224.0*i/sections;
function half_width(x) = sqrt(max(0.01, base_r*base_r - pow(max(0, abs(x)-base_end), 2)));
// Shallow wave: crest-to-trough difference ~3.4 mm, about a nose-sized bump.
function wave_h(x) = 5.4 + 3.4*(0.5 - 0.5*cos(360*x/spacing));
function ring(x) = let(
    w = half_width(x),
    f = w/base_r,
    bevel = min(1.3, w*0.35),
    edge = 3.3*sqrt(f)
)
    concat(
      [[x,-w+bevel,0],[x,w-bevel,0],[x,w,min(1.1,edge*0.45)]],
      [for(j=[0:arc_steps]) let(a=180*j/arc_steps)
          [x,w*cos(a),edge + wave_h(x)*sqrt(f)*sin(a)]],
      [[x,-w,min(1.1,edge*0.45)]]
    );

module ground() {
    pts = [for(i=[0:sections]) each ring(section_x(i))];
    faces = concat(
        [[for(j=[0:ring_size-1]) j]],
        [for(i=[0:sections-1], j=[0:ring_size-1]) each
            let(a=i*ring_size+j, b=i*ring_size+(j+1)%ring_size, c=a+ring_size, d=b+ring_size)
            [[a,c,d],[a,d,b]]],
        [[for(j=[ring_size-1:-1:0]) sections*ring_size+j]]
    );
    polyhedron(points=pts, faces=faces, convexity=12);
}

module head(h) {
    top_angle = acos(flat_r/body_r);
    shoulder = h - dome_h*sin(top_angle);
    difference() {
        union() {
            rotate_extrude(convexity=6)
                polygon(concat(
                    [[0,head_start],[body_r,head_start]],
                    [for(j=[0:20]) let(a=j*top_angle/20) [body_r*cos(a), shoulder + dome_h*sin(a)]],
                    [[hole_d/2,h],[hole_d/2,h-hole_depth],[0,h-hole_depth]]
                ));
            // nose
            translate([0,-11.85,h-20.4]) scale([4.25,3,2.7]) sphere(1,$fn=32);
        }
        // recessed eyes for easy Sharpie fill
        for(x=[-3.65,3.65])
            translate([x,-11.85,h-13.8]) scale([1.5,1.45,2.9]) sphere(1,$fn=28);
    }
}

union() {
    ground();
    for(i=[-4:4]) translate([i*spacing,0,0]) head(i==0 ? shamash_height : short_height);
}
