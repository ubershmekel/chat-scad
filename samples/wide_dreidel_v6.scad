// Wide dreidel V6: six-lobed drive, uninterrupted 7 mm shaft.
// All dimensions in mm. Select part and render (F6).
part = "plate"; // [plate,pyramid,handle,handle_upright,assembled,fit_tests]
base_width = 150;
base_corner_radius = 8;
pyramid_height = 20;
tip_radius = 1.5;
stem_height = 50;
stem_diameter = 7;
spline_count = 6;
spline_radius = 0.85; // Rounded tooth radius
spline_center_radius = 3.35; // Overall spline diameter 8.4 mm
spline_root_fillet = 0.25;
insert_depth = 12;
end_clearance = 0.3;
fit_clearance = 0.15; // Radial clearance, not diametric
retention_intrusion = 0.20; // Pad projects into clearance: 0.05 mm nominal interference
pad_radius = 0.65;
lead_in = 0.7;
socket_chamfer = 0.35;
extraction_notch_width = 2.0;
extraction_notch_depth = 2.0; // Tweezer access if a stem breaks flush
letter_depth = 0.5;
letter_height = 15;
letter_margin = 10;
$fn = 96;
eps = 0.02;

module rounded_square(w,r) {
    offset(r=r) square([w-2*r,w-2*r],center=true);
}
module profile_slice(w,r,z) {
    translate([0,0,z]) linear_extrude(height=eps) rounded_square(w,r);
}
module rounded_pyramid() {
    hull() {
        profile_slice(base_width,base_corner_radius,pyramid_height-eps);
        translate([0,0,tip_radius]) sphere(r=tip_radius);
    }
}
// Six round external teeth, with concave root fillets; core is never necked down.
module drive_profile(clearance=0) {
    $fn=32;
    offset(delta=clearance) offset(r=-spline_root_fillet) offset(r=spline_root_fillet)
        union() {
            circle(d=stem_diameter);
            for(a=[0:360/spline_count:359])
                rotate(a) translate([spline_center_radius,0]) circle(r=spline_radius,$fn=24);
        }
}
module drive_slice(z,clearance=0) {
    translate([0,0,z]) linear_extrude(height=eps) drive_profile(clearance);
}
// Three local sacrificial friction pads, not torque-bearing fins.
// Each is supported by the surrounding socket wall and has sloped ends.
module retention_pads(intrusion) {
    if(intrusion>0)
        for(a=[30,150,270]) rotate([0,0,a]) {
            x=stem_diameter/2+fit_clearance+pad_radius-intrusion;
            hull() {
                translate([x+intrusion,0,-9]) cylinder(h=eps,r=pad_radius,$fn=24);
                translate([x,0,-8]) cylinder(h=eps,r=pad_radius,$fn=24);
            }
            translate([x,0,-8]) cylinder(h=3,r=pad_radius,$fn=24);
            hull() {
                translate([x,0,-5]) cylinder(h=eps,r=pad_radius,$fn=24);
                translate([x+intrusion,0,-4]) cylinder(h=eps,r=pad_radius,$fn=24);
            }
        }
}
// Local top face at z=0. Full-profile bore with lead-in, no inward taper.
module socket(intrusion=retention_intrusion) {
    difference() {
        union() {
            translate([0,0,-insert_depth-end_clearance])
                linear_extrude(height=insert_depth+end_clearance+eps) drive_profile(fit_clearance);
            // Short scaled lead-in keeps the gear valleys open.
            translate([0,0,-socket_chamfer])
                linear_extrude(height=socket_chamfer+eps,
                    scale=1+socket_chamfer/(stem_diameter/2+fit_clearance))
                    drive_profile(fit_clearance);
            // Opposite shallow reliefs between drive teeth, for broken-stub removal.
            for(a=[30,210]) rotate([0,0,a])
                translate([3,-extraction_notch_width/2,-extraction_notch_depth])
                    cube([3.2,extraction_notch_width,extraction_notch_depth+eps]);
        }
        retention_pads(intrusion);
    }
}
// Normalized Hebrew glyph outlines, embedded so no font installation is needed.
// Bold Noto Sans Hebrew shapes. Height = 1, baseline y = 0, centered in x.
glyphs = [
    // נ
    [[[-0.25045,0.0],[-0.25045,0.20731],[-0.00168,0.20731],[-0.00168,0.68489],[-0.0034,0.7132],[-0.01714,0.75544],[-0.02915,0.76937],[-0.0449,0.77957],[-0.08921,0.79123],[-0.11778,0.79269],[-0.21055,0.79269],[-0.18412,1.0],[-0.04988,1.0],[-0.01296,0.99885],[0.05351,0.98961],[0.11013,0.97115],[0.15691,0.94346],[0.1766,0.92615],[0.19391,0.90667],[0.2216,0.86122],[0.24007,0.80713],[0.2493,0.74438],[0.25045,0.70977],[0.25045,0.0]]],
    // ג
    [[[0.0807,0.0],[0.03444,0.21228],[0.01645,0.21228],[-0.00177,0.17634],[-0.03878,0.1162],[-0.05757,0.09201],[-0.07713,0.07143],[-0.12031,0.03943],[-0.14392,0.02801],[-0.16959,0.01936],[-0.22921,0.00946],[-0.26317,0.00822],[-0.30275,0.00822],[-0.30275,0.21871],[-0.26317,0.21871],[-0.23256,0.22093],[-0.17499,0.23326],[-0.14803,0.24338],[-0.09927,0.2687],[-0.05834,0.29838],[-0.02609,0.32948],[-0.00334,0.35852],[-0.00334,0.68594],[-0.00514,0.71402],[-0.01953,0.75591],[-0.03213,0.76973],[-0.04904,0.77984],[-0.098,0.79141],[-0.13004,0.79286],[-0.22693,0.79286],[-0.20072,1.0],[-0.06245,1.0],[-0.02388,0.99884],[0.04532,0.98959],[0.10392,0.97109],[0.15191,0.94333],[0.17194,0.92598],[0.18946,0.90643],[0.21751,0.861],[0.23621,0.80716],[0.24555,0.7449],[0.24672,0.71061],[0.24672,0.29761],[0.30275,0.03958]]],
    // ה
    [[[0.20316,0.0],[0.20316,0.64343],[0.20093,0.67841],[0.18312,0.73439],[0.14749,0.7717],[0.09404,0.79036],[0.06064,0.79269],[-0.4553,0.79269],[-0.42705,1.0],[0.07385,1.0],[0.12004,0.99863],[0.20349,0.98764],[0.27501,0.96566],[0.33461,0.93269],[0.38229,0.88874],[0.41805,0.83379],[0.44189,0.76786],[0.45381,0.69094],[0.4553,0.64835],[0.4553,0.0]],[[-0.43353,0.0],[-0.43353,0.539],[-0.18165,0.55222],[-0.18165,0.0]]],
    // ש
    [[[-0.0009,0.0],[-0.06309,0.00234],[-0.17721,0.02107],[-0.27762,0.05853],[-0.36432,0.11473],[-0.40254,0.14985],[-0.4367,0.18974],[-0.49135,0.28375],[-0.52779,0.39671],[-0.54601,0.52862],[-0.54828,0.60169],[-0.54828,1.0],[-0.30085,1.0],[-0.30085,0.60323],[-0.30085,0.5689],[-0.27531,0.57355],[-0.23083,0.58844],[-0.19516,0.61079],[-0.1683,0.6406],[-0.15817,0.6583],[-0.14237,0.69901],[-0.12431,0.80109],[-0.12205,0.86245],[-0.12205,1.0],[0.12538,1.0],[0.12538,0.87372],[0.12303,0.80859],[0.1042,0.69025],[0.08773,0.63704],[0.06572,0.58842],[0.00258,0.50684],[-0.03855,0.47387],[-0.06165,0.45946],[-0.11352,0.43526],[-0.20549,0.41048],[-0.27626,0.40164],[-0.25834,0.35199],[-0.22288,0.29116],[-0.19352,0.25968],[-0.17713,0.24667],[-0.14087,0.2256],[-0.05518,0.20152],[-0.00576,0.19851],[0.0009,0.19851],[0.0359,0.20035],[0.09958,0.21271],[0.15485,0.23666],[0.20169,0.2722],[0.22195,0.29431],[0.24002,0.31974],[0.26893,0.38172],[0.28821,0.45857],[0.29785,0.55027],[0.29905,0.60169],[0.29905,1.0],[0.54828,1.0],[0.54828,0.60015],[0.54603,0.52712],[0.528,0.39542],[0.49195,0.28291],[0.43787,0.18958],[0.40407,0.1501],[0.36633,0.11531],[0.28068,0.05947],[0.18148,0.02195],[0.06875,0.00274],[0.0073,0.0]]]
];

module engravings() {
    // Each letter reads upright from its corresponding outer edge.
    for (i=[0:3])
        rotate([0,0,-90*i])
            translate([0,-base_width/2+letter_margin,pyramid_height-letter_depth])
                linear_extrude(height=letter_depth+eps)
                    scale([letter_height,letter_height])
                        union() {
                            for (outline=glyphs[i]) polygon(points=outline);
                        }
}


// Portable fallback: Chat SCAD preserves these names as separate objects.
module part(name) { children(); }

module pyramid() {
  part("Pyramid")
    difference() {
        rounded_pyramid();
        translate([0,0,pyramid_height]) socket();
        engravings();
    }
}
// The core continues all the way through the socket. Each tooth blends
// gradually into the shaft above the top face, without a square shoulder.
module handle() {
  part("Handle")
    union() {
        translate([0,0,-insert_depth+lead_in])
            cylinder(h=stem_height+insert_depth-lead_in,d=stem_diameter);
        translate([0,0,-insert_depth])
            cylinder(h=lead_in+eps,d1=stem_diameter-0.7,d2=stem_diameter);
        translate([0,0,-insert_depth+lead_in])
            linear_extrude(height=insert_depth-lead_in+eps) drive_profile();
        // Individual convex tooth hulls keep the valleys open, unlike a hull of the whole gear.
        for(a=[0:360/spline_count:359]) rotate([0,0,a]) {
            hull() {
                translate([spline_center_radius-0.6,0,-insert_depth]) cylinder(h=eps,r=0.5,$fn=24);
                translate([spline_center_radius,0,-insert_depth+lead_in]) cylinder(h=eps,r=spline_radius,$fn=24);
            }
            hull() {
                translate([spline_center_radius,0,0]) cylinder(h=eps,r=spline_radius,$fn=24);
                translate([stem_diameter/2-0.9,0,2.0]) cylinder(h=eps,r=spline_radius,$fn=24);
            }
        }
    }
}
module pyramid_print() {
    translate([0,0,pyramid_height]) rotate([180,0,0]) pyramid();
}
module handle_print() {
    // Horizontal, with a tooth at the bottom; use slicer supports.
    translate([0,0,spline_center_radius+spline_radius]) rotate([0,90,0]) handle();
}
module handle_upright() {
    translate([0,0,stem_height]) rotate([180,0,0]) handle();
}
// Three small coupons printed in the same direction as the real socket.
// Left to right: 0.10, 0.20, 0.30 mm pad intrusion.
module fit_tests() {
    for(i=[0:2]) translate([(i-1)*22,0,0]) rotate([180,0,0])
        difference() {
            translate([0,0,-15]) cylinder(h=15,d=18);
            socket(0.10+0.10*i);
        }
}
assert(insert_depth+end_clearance < pyramid_height-2, "Socket too deep");
assert(letter_margin*pyramid_height/(base_width/2)>letter_depth, "Engraving too close to edge");
if(part=="assembled") {
    pyramid();
    translate([0,0,pyramid_height]) handle();
} else if(part=="pyramid") pyramid_print();
else if(part=="handle") handle_print();
else if(part=="handle_upright") handle_upright();
else if(part=="fit_tests") fit_tests();
else if(part=="plate") {
    pyramid_print();
    translate([-25,base_width/2+15,0]) handle_print();
}
