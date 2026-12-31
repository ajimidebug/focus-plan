FROM python:3.12-slim
WORKDIR /app
COPY server.py schema.json /app/
RUN mkdir /data && chown 10001:10001 /data
USER 10001:10001
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
EXPOSE 8787
CMD ["python","/app/server.py"]
