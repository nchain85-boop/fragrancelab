# row.sh NAME COUNT WIDTH HEIGHT : lay shots side by side
python3 -c "
from PIL import Image
n,c,w,h='$1',$2,$3,$4
o=Image.new('RGB',(w*c,h))
for i in range(c): o.paste(Image.open(f'shots/{n}-{i}.png').convert('RGB').resize((w,h),1),(w*i,0))
o.save('shots/row.png')"
