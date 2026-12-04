import json,re,sys
src,dst,key=sys.argv[1],sys.argv[2],sys.argv[3]
raw=json.load(open(src))[0]['text']
outer=json.loads(raw)['result']
m=re.search(r'<untrusted-data-[^>]+>\n(.*)\n</untrusted-data',outer,re.S)
row=json.loads(m.group(1))[0]; data=row[key] if key in row else list(row.values())[0]
data=data.split('\n#')[0]
open(dst,'w').write(data)
print(dst, data.count('\n')+1)
