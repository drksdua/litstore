FROM nginx:alpine
COPY *.html /usr/share/nginx/html/
COPY assets /usr/share/nginx/html/assets
COPY data /usr/share/nginx/html/data
EXPOSE 80
